// ---------------------------------------------------------------------------
// Checking a message, not just a link.
//
// The link checker answers "is this address what it says it is". A pasted
// message needs a different question answered: what is this text asking me to
// do, and is that the shape of a scam? The wording differs by language, so the
// patterns do too, but the verdict logic underneath is shared: one rule set per
// language, one decision function, no language trusted to produce a different
// kind of answer.
//
// The rule this file keeps: nothing is called safe. A message with no known
// pattern gets "nothing known was found", which is what was actually measured.
// ---------------------------------------------------------------------------

import { extractUrl } from './share.js';
import { detectProofAsk } from './proof-asks.js';
import { parseMoroccanNumbers, type MoroccanNumberKind } from './moroccan-numbers.js';
import { OFFICIAL_SENDERS, findOfficialSender } from './official-senders.js';
import { isVerifiedBrandDomain } from './verified-brand-domains.js';
import { numberVariants } from './ocr-digits.js';

export type MessageLanguage = 'ar' | 'en' | 'fr' | 'es' | 'de' | 'nl';

export type MessageVerdict = 'dangerous' | 'suspicious' | 'clean' | 'empty';

export type MessageSeverity = 'proof' | 'high' | 'medium' | 'low';

export interface MessageSignal {
  code: MessageSignalCode;
  severity: MessageSeverity;
  /** Values a sentence interpolates, e.g. { brand: "CIH" }. */
  params?: Record<string, string | number>;
}

export type MessageSignalCode =
  | 'MSG_CREDENTIAL_ASK'
  | 'MSG_PAYMENT_ASK'
  | 'MSG_ACCOUNT_THREAT'
  | 'MSG_ACCOUNT_SECURITY_ASK'
  | 'MSG_PRIZE'
  | 'MSG_ADVANCED_FEE'
  | 'MSG_JOB_BAIT'
  | 'MSG_GOODS_UNREACHABLE'
  | 'PROOF_SEED_PHRASE'
  | 'PROOF_CARD_PIN'
  | 'PROOF_GIFT_CARD_PAYMENT'
  | 'PROOF_REMOTE_INSTALL'
  | 'PROOF_CRYPTO_PAYMENT'
  | 'MSG_URGENCY'
  | 'MSG_PARCEL_NOTICE'
  | 'MSG_OTP_ASK'
  | 'MSG_SECRECY'
  | 'MSG_INSTITUTION_CLAIM'
  | 'MSG_IMPERSONATION'
  | 'MSG_SHORTENER'
  | 'MSG_LINK'
  | 'MSG_NOTHING_FOUND';

export type PhoneFindingCode = 'PHONE_OFFICIAL_CHANNEL' | 'PHONE_NOT_IN_REGISTRY';

export interface PhoneFinding {
  code: PhoneFindingCode;
  /** What the sentence needs: the number as written, and who publishes it. */
  params: Record<string, string>;
  /** The number exactly as it appears in the message. */
  raw: string;
  /** What the numbering plan says it is. Information, never a verdict. */
  kind: MoroccanNumberKind;
}

export interface MessageReport {
  verdict: MessageVerdict;
  riskScore: number | null;
  signals: MessageSignal[];
  /** The first link in the message, if it has one. */
  link: string | null;
  language: MessageLanguage;
  /**
   * The first number in the message, when there is one, and what the registry
   * says about it. Null when the message carries no number to speak of.
   */
  phone: PhoneFinding | null;
}

interface Rule {
  code: MessageSignalCode;
  severity: MessageSeverity;
  patterns: RegExp[];
}

/**
 * The wording each language uses for the same four asks. These are not
 * translations of one sentence list: each entry is how that language actually
 * phrases the demand, including the shorter forms people type in a text.
 */
const LEXICON: Record<MessageLanguage, Rule[]> = {
  en: [
    {
      code: 'MSG_PARCEL_NOTICE',
      severity: 'medium',
      patterns: [
        /\b(package|parcel|delivery|shipment)\b[^.!?]{0,40}\b(could not|couldn't|unable to|failed|pending|on hold|held|suspended|returned)\b/i,
        /\b(reschedule|redeliver|reschedule delivery|track your (package|parcel)|confirm your address)\b/i,
      ],
    },
    {
      code: 'MSG_JOB_BAIT',
      severity: 'medium',
      patterns: [
        /\b(work from home|remote (work|job)|online job|part[- ]time job)\b/i,
        /\b(earn|make|income|salary)\b[^.!?]{0,25}\b(per day|a day|daily|per week|weekly)\b/i,
        /\b(earn|make)\b[^.!?]{0,20}\b\d+\s*(€|eur|euros?|dirhams?|mad|usd|\$)\b/i,
      ],
    },
    {
      code: 'MSG_OTP_ASK',
      severity: 'high',
      patterns: [
        /\b(send|share|give|reply with|confirm|tell us|forward)\b[^.!?]{0,30}\b(code|otp|pin|password)\b/i,
        /\b(code|otp)\b[^.!?]{0,30}\b(sms|text message|you (just )?(received|got))\b/i,
      ],
    },
    {
      code: 'MSG_SECRECY',
      severity: 'low',
      patterns: [
        /\b(do not|don't|never)\s+(share|tell|give|show)\b[^.!?]{0,30}\b(anyone|anybody|a soul|person)\b/i,
        /\b(keep (this|it) (between us|secret)|between you and me)\b/i,
      ],
    },
    {
      code: 'MSG_CREDENTIAL_ASK',
      severity: 'high',
      patterns: [
        /\b(password|passcode|pin code|one[- ]time (code|password)|verification code|otp|login details|account details|card (number|cvv|details))\b/i,
        /\b(confirm|verify|update|re-?enter)\b[^.!?]{0,30}\b(account|identity|details|card)\b/i,
      ],
    },
    {
      code: 'MSG_PAYMENT_ASK',
      severity: 'high',
      patterns: [
        /(?<!\b(the|a|an|your|my|his|her|this|that|its)\s)\b(send|transfer|pay)\b[^.!?]{0,30}\b(money|funds|\$|£|€|usd|eur|mad|dirhams?|bitcoin|btc|usdt|gift cards?)\b/i,
        /\b(processing|clearance|customs|release|delivery) fee\b/i,
      ],
    },
    {
      // A suspicious transaction and an instruction to secure the account. It is
      // not a threat to close anything, and the card says what the message does.
      code: 'MSG_ACCOUNT_SECURITY_ASK',
      severity: 'medium',
      patterns: [
        /\b(secure|verify|confirm|protect|check)\b[^.!?]{0,25}\b(account|identity|transaction)\b/i,
        /\b(suspicious|unusual|unrecognised|unrecognized)\b[^.!?]{0,25}\b(transaction|activity|login|sign[- ]?in)\b/i,
      ],
    },
    {
      code: 'MSG_ACCOUNT_THREAT',
      severity: 'medium',
      patterns: [
        /\b(account|card|subscription)\b[^.!?]{0,25}\b(suspended|blocked|locked|closed|deactivated|restricted)\b/i,
        /\b(suspended|blocked|locked)\b[^.!?]{0,25}\b(account|card)\b/i,
      ],
    },
    {
      code: 'MSG_PRIZE',
      severity: 'medium',
      patterns: [
        /\byou('ve| have)? (won|been selected|been chosen)\b/i,
        /\b(prize|lottery|jackpot|reward|giveaway)\b[^.!?]{0,25}\b(claim|collect|receive|winner)\b/i,
      ],
    },
    {
      code: 'MSG_URGENCY',
      severity: 'low',
      patterns: [
        /\b(urgent|immediately|right now|within \d+ ?(hours?|minutes?)|final (notice|warning)|last chance|expires today)\b/i,
      ],
    },
  ],
  ar: [
    {
      // A code that arrived by SMS, wanted by the person writing. A bank never
      // asks for one, in fusha or in darija, so this is the ask itself and not
      // a hint towards one.
      code: 'MSG_OTP_ASK',
      severity: 'high',
      patterns: [
        /(صيفط|صيفطي|بعث|ابعث|أرسل|ارسل|عطينا|قول لينا|شارك|دير لينا|مد لينا)[^.!؟]{0,30}(الرمز|رمز|الكود|كود)/,
        /(الرمز|رمز|الكود|كود)[^.!؟]{0,25}(اللي وصلك|وصلك|جاتك|جاك|توصل|ف\s*SMS|SMS)/,
        /(SMS|sms)[^.!؟]{0,25}(الرمز|رمز|الكود|كود)/,
      ],
    },
    {
      // "Do not tell anyone." Alone it is a friend asking for a secret; next to
      // a code or a payment it is the sentence that keeps the victim quiet.
      code: 'MSG_SECRECY',
      severity: 'low',
      patterns: [
        /(ما|لا|مات|مت)\s*(تقول|تخبر|تقوليش|تخبري|تگول|تقولها)[^.!؟]{0,25}(حد|لحد|لشي حد|لأي حد|لأي شخص|لواحد)/,
        /(بينك وبين|سر|سري)[^.!؟]{0,20}(الرمز|الكود|رقم البطاقة)/,
        /(ماتقولش|ما تقولهاش|لا تخبر أحدا|لا تخبر أحداً)/,
        // The same sentence in the spelling it arrives in: "وما تقولش لوالدين".
        /(ما|مات|لا)\s*(تقولش|تخبرش|تقولهاش|تخبرهاش|تقولها)[^.!؟]{0,25}(حد|لوالدين|لوالدي|لأمك|لأبوك|لشي حد|لأي حد)/,
        /(ما|مات)\s*(تقول|تخبر)[^.!؟]{0,15}(لوالدين|لوالدي|لأمك|لأبوك)/,
      ],
    },
    {
      // A job offered over the phone, with a daily figure and a foreign number
      // to write to. The work does not exist; the number is the product.
      code: 'MSG_JOB_BAIT',
      severity: 'medium',
      patterns: [
        /(العمل|الخدمة|الشغل|شغل|عمل|خدمة)[^.!؟]{0,25}(عن بعد|من الدار|من التيليفون|من الهاتف|اونلاين|أونلاين)/,
        /(الربح|الدخل|المكسب|الأجر|ربح|دخل)[^.!؟]{0,30}(بين|من)?\s*\d+/,
        /(ربح|دخل|أرباح)[^.!؟]{0,20}(يومي|فاليوم|في اليوم|بالنهار)/,
      ],
    },
    {
      code: 'MSG_CREDENTIAL_ASK',
      severity: 'high',
      patterns: [
        /(كلمة (ال)?مرور|رمز (ال)?تحقق|رمز (ال)?دخول|بيانات (ال)?بطاقة|رقم (ال)?بطاقة|الرقم السري|معلومات (ال)?حساب)/,
        /(أكد|تأكيد|تحقق|حدّث|حدث)[^.!؟]{0,30}(حساب|هويتك|بيانات|بطاقت|معلوماتك)/,
      ],
    },
    {
      code: 'MSG_PAYMENT_ASK',
      severity: 'high',
      patterns: [
        /(أرسل|ارسل|حوّل|حول|ادفع|دفع|خلّص|خلص|صيفط|بعث)[^.!؟]{0,30}(مبلغ|درهم|دولار|يورو|مال|بطاقة|بيتكوين|عملة)/,
        /(خاصني|خاصتني|بغيت|محتاج)[^.!؟]{0,20}(درهم|فلوس|مال|مبلغ|يورو|دولار|ألف|الف)/,
        /(صيفطهم|صيفطها|صيفط لي|أرسلهم|حولهم)[^.!؟]{0,25}(رقم|حساب|بطاقة)/,
        /(رسوم|مصاريف)[^.!؟]{0,20}(توصيل|تخليص|جمارك|تحويل)/,
      ],
    },
    {
      // "Secure your account" is a request, not a threat to close it.
      code: 'MSG_ACCOUNT_SECURITY_ASK',
      severity: 'medium',
      patterns: [
        /(أمّن|امن|أمن|سيكوريزي|تأكد من|تحقق من)[^.!؟]{0,20}(حسابك|حساب|بطاقتك|هويتك)/,
        /(عملية|معاملة|تحويل)[^.!؟]{0,20}(مشبوهة|مشبوه|غير معتادة|غريبة)/,
      ],
    },
    {
      code: 'MSG_ACCOUNT_THREAT',
      severity: 'medium',
      patterns: [
        /(سيتم|تم|سوف)[^.!؟]{0,25}(إغلاق|ايقاف|إيقاف|تجميد|تعليق)[^.!؟]{0,20}(حساب|بطاقة)/,
        /(حسابك|بطاقتك)[^.!؟]{0,25}(مغلق|موقوف|مجمد|محظور)/,
        // The same threat written the way it arrives: "the account will be shut".
        /(الحساب|حسابك|بطاقتك|الكارط)[^.!؟]{0,25}(غادي يتسد|غادي يتقفل|غادي يتوقف|غيتسد|يتقفل)/,
        /(غادي يتسد|غادي يتقفل|غادي يتوقف)[^.!؟]{0,20}(الحساب|حسابك|البطاقة|الكارط)/,
      ],
    },
    {
      code: 'MSG_PRIZE',
      severity: 'medium',
      patterns: [
        /(فزت|ربحت|تم اختيارك|تهانينا)/,
        /(جائزة|جائزتك|هدية|قسيمة)[^.!؟]{0,25}(استلم|احصل|اسحب|اضغط)/,
        // The promo SMS shape: a coupon, a winner or a prize, with a link or an
        // amount next to it. Measured on the evaluation set: 4 scam rows, 0
        // legitimate messages.
        /(قسيمة|قسائم|كوبون|فائز|فائزين|جوائز|جائزة)[^.!؟]{0,40}(https?:|www\.|\d{2,})/,
        /(فائزين|جوائز|هدية|قسيمة)[^.!؟]{0,30}(سيارة|سياره|نقدية|نقدیه|يومية|يومیه)/,
      ],
    },
    {
      code: 'MSG_URGENCY',
      severity: 'low',
      patterns: [
        /(عاجل|فورا|فوراً|خلال \d+ ساعة|آخر فرصة|ينتهي اليوم|تحذير أخير)/,
        /(بزربة|بزربه|دغيا|فالحين|قبل اليوم|دابا دابا|ضروري اليوم)/,
      ],
    },
  ],
  fr: [
    {
      code: 'MSG_PARCEL_NOTICE',
      severity: 'medium',
      patterns: [
        /\b(colis|livraison|paquet)\b[^.!?]{0,40}\b(n['’]?a pas pu|impossible|n['’]?est pas|non livré|en attente|bloqué|retenu|suspendu)\b/i,
        /\b(reprogrammer|replanifier|relivraison|nouvelle livraison|suivre votre colis)\b/i,
      ],
    },
    {
      // The same job offer, in French: remote work, a daily figure, a number to
      // write to.
      code: 'MSG_JOB_BAIT',
      severity: 'medium',
      patterns: [
        /\b(travail|emploi|poste|mission)\b[^.!?]{0,30}\b(à distance|de chez vous|en ligne|depuis votre téléphone)\b/i,
        /\b(gain|revenu|salaire|rémunération)\b[^.!?]{0,25}\b(par jour|par semaine|quotidien)\b/i,
        /\b(gagnez|gagner)\b[^.!?]{0,20}\b\d+\s*(€|euros?|dirhams?|mad)\b/i,
      ],
    },
    {
      code: 'MSG_OTP_ASK',
      severity: 'high',
      patterns: [
        /\b(envoyez|envoyez-nous|transmettez|communiquez|donnez|répondez avec|renvoyez)\b[^.!?]{0,30}\b(code|sms|mot de passe)\b/i,
        /\b(code|sms)\b[^.!?]{0,25}\b(reçu|reçue|que vous venez de recevoir|par sms)\b/i,
      ],
    },
    {
      code: 'MSG_SECRECY',
      severity: 'low',
      patterns: [
        /\bne (le |la )?(dites|partagez|communiquez|montrez)\b[^.!?]{0,30}\b(à personne|personne)\b/i,
        /\b(gardez|garder)\b[^.!?]{0,20}\b(pour vous|secret)\b/i,
      ],
    },
    {
      code: 'MSG_CREDENTIAL_ASK',
      severity: 'high',
      patterns: [
        /\b(mot de passe|code de (vérification|sécurité)|code confidentiel|identifiants|numéro de carte|cryptogramme|coordonnées bancaires)\b/i,
        /\b(confirmer|vérifier|mettre à jour|saisir)\b[^.!?]{0,30}\b(compte|identité|coordonnées|carte)\b/i,
      ],
    },
    {
      code: 'MSG_PAYMENT_ASK',
      severity: 'high',
      patterns: [
        /(?<!\b(le|la|les|un|une|votre|mon|ce|cette)\s)\b(envoyer|envoyez|transférer|transférez|payer|payez|régler|réglez)\b[^.!?]{0,30}\b(argent|somme|euros?|dollars?|dirhams?|bitcoin|cartes? cadeaux?)\b/i,
        /\b(frais de|paiement de)\b[^.!?]{0,20}\b(douane|livraison|déblocage|dossier)\b/i,
        // A deposit wanted before the goods change hands: the amount is written
        // out, so the sentence is longer than the rule above allows.
        /\b(caution|acompte|dépôt de garantie|arrhes)\b[^.!?]{0,40}\b(dirhams?|euros?|€|virement|espèces|bitcoin)\b/i,
        /\b(envoyez|versez|transférez|payez)[^.!?]{0,40}\b(dirhams?|euros?|montant|somme|\d{3,})\b/i,
      ],
    },
    {
      code: 'MSG_ACCOUNT_THREAT',
      severity: 'medium',
      patterns: [
        /\b(compte|carte|abonnement)\b[^.!?]{0,25}\b(suspendu|bloqué|verrouillé|clôturé|restreint)\b/i,
        /\b(sera|va être)\b[^.!?]{0,20}\b(suspendu|bloqué|clôturé)\b/i,
      ],
    },
    {
      // The same request in French: secure the account, a suspicious transaction.
      code: 'MSG_ACCOUNT_SECURITY_ASK',
      severity: 'medium',
      patterns: [
        /\b(sécurisez|sécuriser|protégez|vérifiez|confirmez)\b[^.!?]{0,25}\b(compte|identité|transaction|opération)\b/i,
        /\b(transaction|opération|paiement)\b[^.!?]{0,25}\b(suspecte|inhabituelle|non reconnue)\b/i,
      ],
    },
    {
      code: 'MSG_PRIZE',
      severity: 'medium',
      patterns: [
        /\bvous (avez|venez de) (gagné|été sélectionné)\b/i,
        /\b(lot|cagnotte|récompense|gains?)\b[^.!?]{0,25}\b(récupérer|réclamer|retirer|gagnant)\b/i,
      ],
    },
    {
      code: 'MSG_URGENCY',
      severity: 'low',
      patterns: [/\b(urgent|immédiatement|tout de suite|dans les \d+ ?heures?|dernier (avis|avertissement)|expire aujourd'hui)\b/i],
    },
  ],
  es: [
    {
      code: 'MSG_CREDENTIAL_ASK',
      severity: 'high',
      patterns: [
        /\b(contraseña|clave|pin|código de (verificación|seguridad)|datos (bancarios|de la tarjeta)|número de tarjeta|cvv)\b/i,
        /\b(confirma|confirme|verifica|verifique|actualiza|actualice)\b[^.!?]{0,30}\b(cuenta|identidad|datos|tarjeta)\b/i,
      ],
    },
    {
      code: 'MSG_PAYMENT_ASK',
      severity: 'high',
      patterns: [
        /\b(envía|envíe|transferir|transfiera|paga|pague)\b[^.!?]{0,30}\b(dinero|euros?|dólares?|dírhams?|bitcoin|tarjetas? regalo)\b/i,
        /\b(gastos|tarifa|pago) de\b[^.!?]{0,20}\b(aduana|envío|entrega|liberación)\b/i,
      ],
    },
    {
      code: 'MSG_ACCOUNT_THREAT',
      severity: 'medium',
      patterns: [
        /\b(cuenta|tarjeta|suscripción)\b[^.!?]{0,25}\b(suspendida|bloqueada|cerrada|restringida)\b/i,
        /\bserá\b[^.!?]{0,20}\b(suspendida|bloqueada|cerrada)\b/i,
      ],
    },
    {
      code: 'MSG_PRIZE',
      severity: 'medium',
      patterns: [
        /\b(ha ganado|has ganado|ha sido seleccionado)\b/i,
        /\b(premio|sorteo|lotería|recompensa)\b[^.!?]{0,25}\b(reclamar|recoger|cobrar|ganador)\b/i,
      ],
    },
    {
      code: 'MSG_URGENCY',
      severity: 'low',
      patterns: [/\b(urgente|inmediatamente|ahora mismo|en \d+ ?horas|último aviso|expira hoy)\b/i],
    },
  ],
  de: [
    {
      code: 'MSG_CREDENTIAL_ASK',
      severity: 'high',
      patterns: [
        /\b(passwort|kennwort|pin|bestätigungscode|sicherheitscode|kartennummer|kartenprüfnummer|cvv|zugangsdaten)\b/i,
        /\b(bestätigen|bestätige|überprüfen|überprüfe|aktualisieren|aktualisiere)\b[^.!?]{0,30}\b(konto|identität|daten|karte)\b/i,
      ],
    },
    {
      code: 'MSG_PAYMENT_ASK',
      severity: 'high',
      patterns: [
        /\b(senden|sende|überweisen|überweise|zahlen|zahle)\b[^.!?]{0,30}\b(geld|euro|dollar|dirham|bitcoin|gutschein)\b/i,
        /\b(gebühr|kosten|zahlung)\b[^.!?]{0,20}\b(zoll|lieferung|freigabe|bearbeitung)\b/i,
      ],
    },
    {
      code: 'MSG_ACCOUNT_THREAT',
      severity: 'medium',
      patterns: [
        /\b(konto|karte|abo)\b[^.!?]{0,25}\b(gesperrt|blockiert|eingefroren|geschlossen|eingeschränkt)\b/i,
        /\b(wird|werden)\b[^.!?]{0,20}\b(gesperrt|blockiert|geschlossen)\b/i,
      ],
    },
    {
      code: 'MSG_PRIZE',
      severity: 'medium',
      patterns: [
        /\b(sie haben|du hast)\b[^.!?]{0,15}\b(gewonnen|teilgenommen)\b/i,
        /\b(preis|gewinn|lotterie|belohnung)\b[^.!?]{0,25}\b(abholen|einlösen|erhalten|gewinner)\b/i,
      ],
    },
    {
      code: 'MSG_URGENCY',
      severity: 'low',
      patterns: [/\b(dringend|sofort|umgehend|innerhalb von \d+ ?stunden|letzte (warnung|mahnung)|läuft heute ab)\b/i],
    },
  ],
  nl: [
    {
      code: 'MSG_CREDENTIAL_ASK',
      severity: 'high',
      patterns: [
        /\b(wachtwoord|pincode|bevestigingscode|verificatiecode|inloggegevens|kaartnummer|cvv|bankgegevens)\b/i,
        /\b(bevestig|bevestigen|verifieer|verifiëren|werk|werken)\b[^.!?]{0,30}\b(account|identiteit|gegevens|kaart)\b/i,
      ],
    },
    {
      code: 'MSG_PAYMENT_ASK',
      severity: 'high',
      patterns: [
        /\b(stuur|storten|overmaken|maak|maakt|betaal|betalen)\b[^.!?]{0,30}\b(geld|euro|dollar|dirham|bitcoin|cadeaubon)\b/i,
        /\bmaak\b[^.!?]{0,15}\bover\b[^.!?]{0,25}\b(euro|euros|dollar|dirham|geld)\b/i,
        /\b(kosten|kosten voor|verwerkingskosten)\b[^.!?]{0,20}\b(douane|levering|vrijgave|verzending)\b/i,
      ],
    },
    {
      code: 'MSG_ACCOUNT_THREAT',
      severity: 'medium',
      patterns: [
        /\b(account|kaart|abonnement)\b[^.!?]{0,25}\b(geblokkeerd|opgeschort|gesloten|beperkt|geblokkeerd)\b/i,
        /\b(wordt|zullen)\b[^.!?]{0,20}\b(geblokkeerd|opgeschort|gesloten)\b/i,
      ],
    },
    {
      code: 'MSG_PRIZE',
      severity: 'medium',
      patterns: [
        /\b(je hebt|u heeft)\b[^.!?]{0,15}\b(gewonnen|prijs)\b/i,
        /\b(prijs|loterij|beloning|winnaar)\b[^.!?]{0,25}\b(claimen|ophalen|ontvangen)\b/i,
      ],
    },
    {
      code: 'MSG_URGENCY',
      severity: 'low',
      patterns: [/\b(dringend|onmiddellijk|meteen|binnen \d+ ?uur|laatste (waarschuwing|kans)|verloopt vandaag)\b/i],
    },
  ],
};

// ---------------------------------------------------------------------------
// Arabic written the way it arrives.
//
// A message is typed on a phone, forwarded, and typed again. The same word
// comes back with a Persian yeh, an Arabic-Indic digit, a tatweel stretched
// between letters, or a byte-order mark glued to the first word. None of that
// changes what the message says, so it is normalised before the patterns read
// it. The text kept for the report is the original.
// ---------------------------------------------------------------------------
export function normalizeArabic(text: string): string {
  return (text ?? '')
    .replace(/[\uFEFF\u200B-\u200F\u202A-\u202E]/g, '')
    .replace(/\u0640/g, '')
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\u06CC/g, '\u064A')
    .replace(/\u06A9/g, '\u0643');
}

// ---------------------------------------------------------------------------
// Gulf bank SMS.
//
// The Moroccan lexicon below is written for the messages that arrive in
// Morocco: "سيتم إيقاف حسابك", "أكد بياناتك". The Gulf messages that reach the
// same people are built differently: the card is "محظور" or "وقف", the bank is
// named in the first line, and the whole demand is a phone number to call.
// They get their own rules so that adding them does not loosen the Moroccan
// ones, and so a word that means one thing in Casablanca is not stretched to
// mean another here.
// ---------------------------------------------------------------------------
const GULF_AR: Rule[] = [
  {
    code: 'MSG_ACCOUNT_THREAT',
    severity: 'medium',
    patterns: [
      /(تم|سيتم|سوف)\s*(حظر|ايقاف|إيقاف|اغلاق|إغلاق|تجميد|تعليق|وقف)\s*(بطاقة|بطاقه|حساب|حسابك)/,
      /(بطاقة|بطاقه)\s*(الصراف|صراف)?[^.!؟]{0,15}(وقف|محظور|مغلق|موقوف|متوقف)/,
      /(حسابك|بطاقتك|بطاقه)[^.!؟]{0,20}(محظور|موقوف|مغلق|متوقف|موقف)/,
    ],
  },
  {
    code: 'MSG_IMPERSONATION',
    severity: 'medium',
    patterns: [
      /(الراجحي|الأهلي|الاهلي|مصرف الرياض|سامبا|بنك البلاد|الجزيرة|الإنماء|الانماء|السعودي الفرنسي|بنك)[^.!؟]{0,40}(اتصل|اتصلي|اتصلوا|تواصل|تصل|راسل)/,
      /(تحديث|تجديد)\s*(بطاقة|بطاقه|البطاقة|بيانات|حسابك)/,
    ],
  },
];

// ---------------------------------------------------------------------------
// A code that arrives is not a code that is asked for.
//
// "كلمة مرور لمرة واحدة، رمز: 7682" is the bank sending the person a code. The
// same words become a credential ask the moment the message wants the secret
// back: send it, share it, confirm it, enter it. Only the second one is a
// finding, and the ask has to be there in words.
// ---------------------------------------------------------------------------
// The message states the code itself: "your verification code is 4821". That is
// the bank or the platform sending one, not a person asking for it.
const CODE_DELIVERED =
  /(رمز|كود|code|otp)[^.!؟?]{0,20}(هو|:|\bis\b|\best\b)\s*\d{4,8}|\d{4,8}\s*(هو|is)?\s*(رمز|كود)/i;

const OTP_DELIVERY =
  /(كلمة مرور لمرة واحدة|كلمة المرور المؤقتة|الرقم السري المؤقت|رمز التحقق|رمز الدخول|رمز:|one[- ]time (code|password)|verification code|mot de passe à usage unique|code de vérification)/i;
const OTP_ASK =
  /(أرسل|ارسل|ابعث|شارك|أكد|اكد|تأكيد|أدخل|ادخل|تحقق|قم بتأكيد|send|share|confirm|enter|reply|communiquez|envoyez|confirmez|saisissez|transmettez)/i;

/** Links that hide where they go. They are not proof of anything on their own. */
const SHORTENER_HOSTS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
  'rebrand.ly',
  'tiny.cc',
  'bit.do',
]);

const WEIGHT: Record<MessageSeverity, number> = { proof: 100, high: 40, medium: 25, low: 10 };

export function normalizeMessageLanguage(input: string | null | undefined): MessageLanguage {
  const value = (input ?? '').trim().toLowerCase();
  if (value.startsWith('ar') || value === 'arabic' || value === 'darija') return 'ar';
  if (value.startsWith('fr') || value === 'french') return 'fr';
  if (value.startsWith('es') || value === 'spanish') return 'es';
  if (value.startsWith('de') || value === 'german') return 'de';
  if (value.startsWith('nl') || value === 'dutch') return 'nl';
  return 'en';
}

function hostOf(link: string | null): string | null {
  if (!link) return null;
  try {
    return new URL(link).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

// The words that make a number the subject of the message: the message is
// pretending to be an institution, so the number it gives is worth a sentence.
const INSTITUTION_CLAIM =
  /(بنك|بنكي|حساب|حسابك|رصيد|بطاقة|بطاقتك|كارط|تسديد|سدد|خلص|خلّص|دفع|أداء|تحويل|شركة|مؤسسة|اتصالات|تأمين|ضمان|جمارك|ضرائب|بريد|كوليس|طرد|شحنة|توصيل|compte|banque|carte|paiement|impôt|douane|assurance|livraison|colis|bank|account|payment)/i;

// Saying you paid a bill is not claiming to be the company you paid. This is the
// narrower test: the message says it IS the institution, in the first person, or
// it opens as a service desk.
const CLAIMS_TO_BE =
  /(أنا|نحن|هذه|هذا)[^.!؟]{0,25}(من|نيابة عن|باسم)[^.!؟]{0,25}(بنك|شركة|مؤسسة|إدارة|مصلحة|مكتب|اتصالات|تأمين|بريد)/;
const SERVICE_DESK =
  /(خدمة (العملاء|الزبناء|المشتركين)|فريق (الدعم|الأمن)|المصلحة (المالية|التجارية)|إدارة (البنك|الحسابات))/;
const CLAIMS_TO_BE_FR =
  /\b(je suis|nous sommes)\b[^.!?]{0,25}\b(du|de la|des|de votre)\b[^.!?]{0,25}\b(service|banque|compte|société|entreprise)\b/i;
const CLAIMS_TO_BE_EN =
  /\b(i am|i'm|we are|this is)\b[^.!?]{0,25}\b(from|with|of|your)\b[^.!?]{0,25}\b(bank|company|service|team|support)\b/i;
const SERVICE_DESK_FR = /\b(service client|service des comptes|équipe (support|fraude))\b/i;
const SERVICE_DESK_EN = /\b(customer service|fraud team|support team|security team)\b/i;

/** True only when the message says it comes from an institution. */
function claimsToBeInstitution(text: string): boolean {
  return (
    CLAIMS_TO_BE.test(text) ||
    SERVICE_DESK.test(text) ||
    CLAIMS_TO_BE_FR.test(text) ||
    CLAIMS_TO_BE_EN.test(text) ||
    SERVICE_DESK_FR.test(text) ||
    SERVICE_DESK_EN.test(text)
  );
}

/** True when the message names an institution, or talks like one. */
function claimsInstitution(text: string): boolean {
  if (INSTITUTION_CLAIM.test(text)) return true;
  const lower = text.toLowerCase();
  return OFFICIAL_SENDERS.some(
    (sender) => lower.includes(sender.institution.toLowerCase()) || text.includes(sender.institutionAr),
  );
}

/**
 * The first number in the message, and what the registry says about it.
 *
 * One number only: the card carries one sentence, and the number the reader
 * meets first is the one the message is putting in front of them. A short code
 * is only worth a sentence when the registry publishes it (4747) or when the
 * message asks the reader to call it; otherwise every price in the text would
 * become a finding.
 *
 * This never touches the verdict or the score. A published channel is not proof
 * of a sender, and a number we do not hold is not proof against one.
 */
function findPhoneFinding(text: string, lang: MessageLanguage): PhoneFinding | null {
  // A number is only worth a sentence when the message is about an institution:
  // it names one, it talks like one, or the number is a short code. A mobile
  // number in an ordinary message is not a finding, and saying "we hold nothing
  // on this number" there would frighten someone about their cousin's phone.
  const institutional = claimsInstitution(text);
  for (const number of parseMoroccanNumbers(text)) {
    const sender = findOfficialSender(number);
    if (!sender && number.kind === 'short' && !number.called) continue;
    if (!sender && number.kind !== 'short' && !institutional) continue;
    if (sender) {
      return {
        code: 'PHONE_OFFICIAL_CHANNEL',
        raw: number.raw,
        kind: number.kind,
        params: {
          number: number.raw,
          institution: lang === 'ar' ? sender.institutionAr : sender.institution,
          purpose: lang === 'ar' ? sender.purposeAr : sender.purpose,
        },
      };
    }
    return { code: 'PHONE_NOT_IN_REGISTRY', raw: number.raw, kind: number.kind, params: { number: number.raw } };
  }
  return null;
}

/**
 * What the message asks for, measured in the language it is written in.
 * The same four asks are looked for in every language: credentials, money, a
 * threat to the account, and a prize. Urgency and a disguised link are counted
 * as supporting evidence, never as the reason on their own.
 */
// A smish writes the address without a scheme: "cih-securite.com/verify". The
// shared extractor wants a scheme, so the message reader supplies one rather
// than reporting that the message has no link at all.
// The rental-and-resale scam: a deposit wanted for something the seller will not
// let you see, because they are away and the keys are with someone else. Each
// half is an ordinary sentence; together they are the reason the goods stay out
// of reach.
const SELLER_AWAY =
  /(خارج (المغرب|البلاد|المدينة)|برا المغرب|ماشي فالمغرب|ما كنش فالمغرب|انا خارج المغرب|je suis (à l['’]?étranger|pas sur place)|j['’]habite à l['’]étranger|i['’]?m (abroad|out of (the )?country|not in town)|i am (abroad|out of (the )?country|not in town))/i;
const GOODS_HELD =
  /((الكيسان|المفاتيح|السلعة|المنتج|الشقة|الدار)[^.!؟]{0,30}(عند (صاحبي|صاحبتي|جاري|واحد|الشركة)|فالمستودع|عندو)|(clés|bien|appartement|marchandise)[^.!?]{0,30}(chez (mon|un|une) (ami|amie|voisin|voisine)|en dépôt|au dépôt)|(keys|goods|item|flat|apartment)[^.!?]{0,30}(with (my|a) (friend|neighbour|neighbor)|in storage|at (my|a) friend))/i;
const DEPOSIT_WORD = /(ضمان|عربون|تسبيق|شهر ضمان|caution|acompte|dépôt de garantie|deposit|down payment|advance payment)/i;

// A number from outside the country: the contact a fake job offer wants you to
// write to. A country code is written with a plus, and the rest of the number is
// long. The two are tested apart because a reading out of an Arabic picture can
// split them — "88472 +91" is one number the reader put back to front.
const FOREIGN_NUMBER = /(?:^|[^\d])\+\d{1,3}(?!\d)/;
const ENOUGH_DIGITS = /(?:\d[^\d]*){5,}/;

const BARE_DOMAIN =
  /(?<![@\w.-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|ma|net|org|info|top|help|click|xyz|site|online|shop|app|fr|es|de|nl|co|io|me|link|live|icu|buzz|support|pay|pro|store|website|space|club|vip|work|life|world|today|center|dev|biz|asia|africa|paris|cloud|email|news|sale|tech|zone|cyou|rest|fun|host|press|services|solutions|team|tools|uk|ca|be|ch|it|pt|ru|cn|tr|in|br|mx|ae|sa|qa|kw|eg|dz|tn))(?![\w-])(\/[^\s]*)?/i;

function bareLink(body: string): string | null {
  const match = BARE_DOMAIN.exec(body);
  if (!match) return null;
  const host = match[1].toLowerCase();
  // A sentence that ends a clause is not an address: "شكرا.نتكلم" and the like
  // carry no path, and a two-letter tail is a word, not a domain.
  if (!match[2] && host.split('.').pop()!.length < 2) return null;
  return `https://${host}${match[2] ?? ''}`;
}

export function checkMessage(text: string, language: string | null | undefined = 'en'): MessageReport {
  const lang = normalizeMessageLanguage(language);
  const body = (text ?? '').trim();
  const link = extractUrl({ title: '', text: body, url: '' }) ?? bareLink(body);

  if (!body) {
    return { verdict: 'empty', riskScore: null, signals: [], link: null, language: lang, phone: null };
  }

  const phone = findPhoneFinding(body, lang);

  // The rules follow the script the message is written in, not the language the
  // screen is set to: a French bank SMS pasted with the app in Arabic is still a
  // French message, and it was read with Arabic rules and missed.
  const arabicScript = /[\u0600-\u06FF]/.test(body);
  // Arabic is read the way it was written, not the way it was typed.
  const matchBody = arabicScript ? normalizeArabic(body) : body;
  // A delivered code is not an ask, whether or not the message also says not to
  // share it: that sentence is what every real one-time-code SMS says.
  const delivered = CODE_DELIVERED.test(matchBody);
  const otpDelivery = (OTP_DELIVERY.test(matchBody) && !OTP_ASK.test(matchBody)) || delivered;

  const found = new Map<MessageSignalCode, MessageSeverity>();
  // A Latin-script message is read with both the French and the English rules:
  // the two are word-specific enough that the pair costs nothing on the other's
  // messages, and a message is not always written in the language of the screen.
  const rules = arabicScript
    ? [...LEXICON.ar, ...GULF_AR]
    : [...(LEXICON[lang] ?? []), ...LEXICON.en, ...LEXICON.fr];
  for (const rule of rules) {
    // A delivered one-time code is not an ask for one.
    if (rule.code === 'MSG_CREDENTIAL_ASK' && otpDelivery) continue;
    if ((rule.code === 'MSG_OTP_ASK' || rule.code === 'MSG_SECRECY') && delivered) continue;
    if (rule.patterns.some((pattern) => pattern.test(matchBody))) {
      const existing = found.get(rule.code);
      if (!existing || WEIGHT[rule.severity] > WEIGHT[existing]) found.set(rule.code, rule.severity);
    }
  }

  // A prize or an inheritance, plus a payment wanted before it is released, is
  // the advanced-fee shape the IC3 report files 2,020 complaints and $65.9m
  // under. Both halves are already detected; the pair is the finding.
  if (found.has('MSG_PRIZE') && found.has('MSG_PAYMENT_ASK')) found.set('MSG_ADVANCED_FEE', 'high');

  // The proof layer, the same one the page path runs. A seed-phrase ask in a
  // message is the same ask as a seed-phrase ask on a page, and the person who
  // pasted it came to us before acting.
  const proofAsk = detectProofAsk(body);
  if (proofAsk) found.set(proofAsk.code as MessageSignalCode, 'proof');

  // Saying "I am from the bank's accounts desk" is not a scam on its own: people
  // forward bank notices to each other. It is the frame the other signals sit
  // in, so it counts, at the weight of a hint.
  if (claimsToBeInstitution(body)) found.set('MSG_INSTITUTION_CLAIM', 'low');

  // "I sent you 500 dirhams" is an ordinary sentence between two people. The
  // verb alone is not a demand: without an institution, a link, a deadline or a
  // secrecy line, the money rule drops to a hint.
  const demandContext =
    claimsInstitution(body) ||
    Boolean(link) ||
    found.has('MSG_URGENCY') ||
    found.has('MSG_SECRECY') ||
    found.has('MSG_ACCOUNT_THREAT');
  if (found.get('MSG_PAYMENT_ASK') === 'high' && !demandContext) {
    found.set('MSG_PAYMENT_ASK', 'low');
  }

  if (link) {
    // Nothing but a link, with no words around it: that is what an unsolicited
    // phishing SMS looks like, and there is nothing else to read.
    const words = body.replace(link, '').replace(/https?:\/\/\S+/g, '').trim();
    found.set('MSG_LINK', words.length < 3 ? 'medium' : 'low');
  }
  const host = hostOf(link);
  if (host && SHORTENER_HOSTS.has(host)) found.set('MSG_SHORTENER', 'low');

  // A deposit for goods the seller keeps out of reach: away, or the keys are
  // with a third party, or the item is in a warehouse. The money goes first and
  // the goods never arrive.
  if (
    found.has('MSG_PAYMENT_ASK') &&
    DEPOSIT_WORD.test(matchBody) &&
    (SELLER_AWAY.test(matchBody) || GOODS_HELD.test(matchBody))
  ) {
    found.set('MSG_GOODS_UNREACHABLE', 'high');
  }

  const signals: MessageSignal[] = [...found.entries()].map(([code, severity]) => ({ code, severity }));
  const score = signals.reduce((total, signal) => total + WEIGHT[signal.severity], 0);
  const has = (code: MessageSignalCode) => signals.some((signal) => signal.code === code);

  if (signals.length === 0) {
    signals.push({ code: 'MSG_NOTHING_FOUND', severity: 'low' });
    return { verdict: 'clean', riskScore: 0, signals, link, language: lang, phone };
  }

  // Credentials or money, plus a threat or a prize, is the classic pairing: the
  // two halves of a scam do not usually appear alone in the same message.
  const twoHalves =
    (has('MSG_CREDENTIAL_ASK') || has('MSG_PAYMENT_ASK')) && (has('MSG_ACCOUNT_THREAT') || has('MSG_PRIZE'));
  // Money wanted through a link, with a clock on it, is the parcel-fee and
  // customs-fee shape. An invoice that expects to be paid does not usually
  // threaten a deadline in the same breath.
  const moneyOnADeadline = has('MSG_PAYMENT_ASK') && has('MSG_URGENCY') && has('MSG_LINK');
  const hasProof = signals.some((signal) => signal.severity === 'proof');
  // Two sentences that never appear in a real one: a code that arrived by SMS,
  // wanted by the sender, and a request for silence about it. Either pairing is
  // the whole scam, whatever the rest of the message says.
  const otpWithSilence = has('MSG_OTP_ASK') && (has('MSG_SECRECY') || has('MSG_INSTITUTION_CLAIM'));
  // A stranger's money request that tells the reader to keep it quiet is the
  // WhatsApp takeover: the account is not the person any more.
  const moneyWithSilence = has('MSG_PAYMENT_ASK') && has('MSG_SECRECY');
  // A parcel notice with a link is a notice to act on a link, which is the shape
  // of every delivery smish.
  const parcelWithLink = has('MSG_PARCEL_NOTICE') && Boolean(link);
  // Money wanted on a link that is not the sender's own proven domain: the fee
  // demand, the deposit before the goods, the customs charge. A brand's proven
  // domain is not that shape, so it does not decide anything on its own.
  const moneyWithLink = has('MSG_PAYMENT_ASK') && Boolean(host) && !isVerifiedBrandDomain(host!);
  // A job offer with a daily figure, plus a number or a link to answer: the
  // work does not exist, the contact is the product.
  // A number read out of an Arabic screenshot can arrive with its digits in the
  // wrong order, so the signal reads the variants rather than the raw line.
  const foreignNumber = numberVariants(body).some(
    (variant) => FOREIGN_NUMBER.test(variant) && ENOUGH_DIGITS.test(variant),
  );
  const jobBaitWithContact = has('MSG_JOB_BAIT') && (Boolean(phone) || Boolean(link) || foreignNumber);
  // A threat to the account with a clock on it is the bank-alert shape: no bank
  // asks you to secure an account in the next hour through a message.
  const accountThreatWithClock =
    (has('MSG_ACCOUNT_THREAT') || has('MSG_ACCOUNT_SECURITY_ASK')) && has('MSG_URGENCY');
  // A hint is not an accusation. A message that only mentions a bank, or only
  // says money was sent, is an ordinary message: it stays safe, with the hints
  // kept as the reason it was read that way. Suspicion starts at a medium
  // finding or two hints together.
  const hasMediumOrWorse = signals.some(
    (signal) => signal.severity === 'medium' || signal.severity === 'high' || signal.severity === 'proof',
  );
  const verdict: MessageVerdict =
    hasProof ||
    twoHalves ||
    moneyOnADeadline ||
    otpWithSilence ||
    moneyWithSilence ||
    parcelWithLink ||
    moneyWithLink ||
    jobBaitWithContact ||
    // A deposit for goods the seller keeps out of reach is the whole finding.
    has('MSG_GOODS_UNREACHABLE') ||
    accountThreatWithClock ||
    score >= 65
    ? 'dangerous'
    : !hasMediumOrWorse && score < 25
      ? 'clean'
      : 'suspicious';

  return {
    verdict,
    riskScore: Math.max(0, Math.min(100, score)),
    signals,
    link,
    language: lang,
    phone,
  };
}
