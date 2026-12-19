// ---------------------------------------------------------------------------
// The one-tap share target.
//
// A person shares a message or a link from any app into Sussbury. Android opens
// /share with title, text and url in the query string; this screen reads them,
// pulls out the link, and checks it without anyone typing. When there is no
// link, when the device cannot share into a web app, or when nobody is signed
// in, it says so in plain words instead of showing an empty checker.
// ---------------------------------------------------------------------------

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link2, Loader2, ShieldAlert, ShieldCheck, ShieldQuestion, ArrowLeft, Share2, LogIn } from 'lucide-react';
import supabase from '../lib/supabase';
import { getAuthHeaders } from '../lib/api';
import { renderReasons, type ScanSignal } from '../lib/reasons';
import { explainScanWithTemplates } from '../lib/explanations';
import { PENDING_SHARE_KEY, extractUrl, readSharePayload, shareTargetUnsupported } from '../lib/share';
import { clearSharedPayload, readSharedPayload } from '../lib/share-image';
import { identifyFile } from '../lib/file-identity';
import { readImage } from '../lib/image-read';

type Verdict = 'safe' | 'suspicious' | 'dangerous' | 'unknown';
type Lang = 'ar' | 'en' | 'fr' | 'es' | 'de' | 'nl';

const LANG_BY_NAME: Record<string, Lang> = {
  Arabic: 'ar',
  English: 'en',
  French: 'fr',
  Spanish: 'es',
  German: 'de',
  Dutch: 'nl',
};

interface Copy {
  title: string;
  checking: string;
  checkingBody: string;
  score: string;
  why: string;
  next: string;
  safe: string;
  suspicious: string;
  dangerous: string;
  unknown: string;
  openApp: string;
  noLinkTitle: string;
  noLinkBody: string;
  sharedText: string;
  signInTitle: string;
  signInBody: string;
  signInCta: string;
  readingImage: string;
  imagePrivacy: string;
  imageNoText: string;
  imageNotAPicture: string;
  iosTitle: string;
  iosBody: string;
  iosCta: string;
  failed: string;
}

const COPY: Record<Lang, Copy> = {
  ar: {
    title: 'فحص ما شاركته',
    checking: 'جارٍ فحص الرابط…',
    checkingBody: 'لا حاجة لكتابة شيء. النتيجة تظهر أدناه.',
    score: 'درجة الخطر',
    why: 'السبب',
    next: 'ما العمل الآن',
    safe: 'سالم',
    suspicious: 'مشبوه',
    dangerous: 'خطر',
    unknown: 'تعذر التحقق',
    openApp: 'افتح Sussbury',
    noLinkTitle: 'لا يوجد رابط فيما شاركته',
    noLinkBody: 'Sussbury يفحص الروابط. وصلت الرسالة، لكنها لا تحتوي عنوان موقع لفحصه.',
    sharedText: 'ما شاركته',
    signInTitle: 'سجّل الدخول مرة واحدة، ثم يُفحص تلقائياً',
    signInBody: 'ما شاركته محفوظ على هذا الجهاز. بعد الدخول يجري الفحص وتظهر النتيجة هنا.',
    signInCta: 'سجّل الدخول وافحصه',
    readingImage: 'جارٍ قراءة الصورة…',
    imagePrivacy: 'الصورة تُقرأ مرة واحدة ولا تُخزَّن.',
    imageNoText: 'لم نقرأ رسالة واضحة في هذه الصورة. جرّب صورة أوضح.',
    imageNotAPicture: 'هذا الملف ليس صورة. لا تفتحه ولا تُمرّره لأحد.',
    iosTitle: 'الآيفون لا يتيح الموقع في قائمة المشاركة',
    iosBody: 'Safari لا يسمح بظهور موقع في قائمة المشاركة. انسخ الرابط، افتح Sussbury والصقه: نفس الفحص، بضغطة إضافية.',
    iosCta: 'الصق الرابط في Sussbury',
    failed: 'تعذر إجراء الفحص. أعد المحاولة بعد قليل.',
  },
  en: {
    title: 'Checking what you shared',
    checking: 'Checking the link…',
    checkingBody: 'No need to type anything. The result appears below.',
    score: 'Risk score',
    why: 'Why',
    next: 'What to do next',
    safe: 'Safe',
    suspicious: 'Suspicious',
    dangerous: 'Dangerous',
    unknown: 'Could not verify',
    openApp: 'Open Sussbury',
    noLinkTitle: 'There was no link in what you shared',
    noLinkBody: 'Sussbury checks links. The message arrived, but it does not contain a web address to check.',
    sharedText: 'What you shared',
    signInTitle: 'Sign in once, then it checks by itself',
    signInBody: 'Your share is saved on this device. After you sign in, the check runs and the result appears here.',
    signInCta: 'Sign in and check it',
    readingImage: 'Reading the picture…',
    imagePrivacy: 'The picture is read once and never stored.',
    imageNoText: 'We could not read a clear message in this picture. Try a sharper one.',
    imageNotAPicture: 'This file is not a picture. Do not open it and do not forward it.',
    iosTitle: 'iPhone cannot share into a web app',
    iosBody: 'Safari does not let a website appear in the share sheet. Copy the link, open Sussbury and paste it: same check, one extra tap.',
    iosCta: 'Paste the link in Sussbury',
    failed: 'The check could not run. Try again in a moment.',
  },
  fr: {
    title: 'Vérification de ce que vous avez partagé',
    checking: 'Vérification du lien…',
    checkingBody: 'Rien à saisir. Le résultat apparaît ci-dessous.',
    score: 'Score de risque',
    why: 'Pourquoi',
    next: 'Que faire ensuite',
    safe: 'Sûr',
    suspicious: 'Suspect',
    dangerous: 'Dangereux',
    unknown: 'Vérification impossible',
    openApp: 'Ouvrir Sussbury',
    noLinkTitle: "Aucun lien dans ce que vous avez partagé",
    noLinkBody: "Sussbury vérifie les liens. Le message est bien arrivé, mais il ne contient pas d'adresse web à vérifier.",
    sharedText: 'Ce que vous avez partagé',
    signInTitle: 'Connectez-vous une fois, la vérification se fait seule',
    signInBody: 'Votre partage est enregistré sur cet appareil. Après connexion, la vérification se lance et le résultat s\'affiche ici.',
    signInCta: 'Se connecter et vérifier',
    readingImage: 'Lecture de l’image…',
    imagePrivacy: 'L’image est lue une fois et n’est pas conservée.',
    imageNoText: 'Nous n’avons pas lu de message clair dans cette image. Essayez une image plus nette.',
    imageNotAPicture: 'Ce fichier n’est pas une image. Ne l’ouvrez pas et ne le transmettez pas.',
    iosTitle: "L'iPhone ne peut pas partager vers une application web",
    iosBody: "Safari n'autorise pas un site à figurer dans le menu de partage. Copiez le lien, ouvrez Sussbury et collez-le: même vérification, un geste de plus.",
    iosCta: 'Coller le lien dans Sussbury',
    failed: "La vérification n'a pas pu être lancée. Réessayez dans un instant.",
  },
  es: {
    title: 'Comprobando lo que compartiste',
    checking: 'Comprobando el enlace…',
    checkingBody: 'No hace falta escribir nada. El resultado aparece abajo.',
    score: 'Puntuación de riesgo',
    why: 'Por qué',
    next: 'Qué hacer ahora',
    safe: 'Seguro',
    suspicious: 'Sospechoso',
    dangerous: 'Peligroso',
    unknown: 'No se pudo verificar',
    openApp: 'Abrir Sussbury',
    noLinkTitle: 'No había ningún enlace en lo que compartiste',
    noLinkBody: 'Sussbury comprueba enlaces. El mensaje llegó, pero no contiene una dirección web que comprobar.',
    sharedText: 'Lo que compartiste',
    signInTitle: 'Inicia sesión una vez y se comprueba solo',
    signInBody: 'Lo que compartiste queda guardado en este dispositivo. Al iniciar sesión, la comprobación se ejecuta y el resultado aparece aquí.',
    signInCta: 'Iniciar sesión y comprobar',
    readingImage: 'Leyendo la imagen…',
    imagePrivacy: 'La imagen se lee una vez y no se guarda.',
    imageNoText: 'No leímos un mensaje claro en esta imagen. Prueba con una más nítida.',
    imageNotAPicture: 'Este archivo no es una imagen. No lo abras ni lo reenvíes.',
    iosTitle: 'El iPhone no puede compartir a una aplicación web',
    iosBody: 'Safari no permite que un sitio aparezca en el menú de compartir. Copia el enlace, abre Sussbury y pégalo: la misma comprobación con un toque más.',
    iosCta: 'Pegar el enlace en Sussbury',
    failed: 'La comprobación no pudo ejecutarse. Inténtalo en un momento.',
  },
  de: {
    title: 'Prüfung dessen, was du geteilt hast',
    checking: 'Link wird geprüft…',
    checkingBody: 'Du musst nichts eingeben. Das Ergebnis erscheint unten.',
    score: 'Risikowert',
    why: 'Warum',
    next: 'Was jetzt zu tun ist',
    safe: 'Sicher',
    suspicious: 'Verdächtig',
    dangerous: 'Gefährlich',
    unknown: 'Nicht prüfbar',
    openApp: 'Sussbury öffnen',
    noLinkTitle: 'Im Geteilten war kein Link',
    noLinkBody: 'Sussbury prüft Links. Die Nachricht ist angekommen, enthält aber keine Webadresse zum Prüfen.',
    sharedText: 'Was du geteilt hast',
    signInTitle: 'Einmal anmelden, danach prüft es sich selbst',
    signInBody: 'Dein geteilter Inhalt ist auf diesem Gerät gespeichert. Nach der Anmeldung läuft die Prüfung und das Ergebnis erscheint hier.',
    signInCta: 'Anmelden und prüfen',
    readingImage: 'Das Bild wird gelesen…',
    imagePrivacy: 'Das Bild wird einmal gelesen und nicht gespeichert.',
    imageNoText: 'Wir konnten in diesem Bild keine klare Nachricht lesen. Versuche ein schärferes Bild.',
    imageNotAPicture: 'Diese Datei ist kein Bild. Öffne sie nicht und leite sie nicht weiter.',
    iosTitle: 'Das iPhone kann nicht in eine Web-App teilen',
    iosBody: 'Safari lässt keine Website im Teilen-Menü zu. Kopiere den Link, öffne Sussbury und füge ihn ein: gleiche Prüfung, ein Tipp mehr.',
    iosCta: 'Link in Sussbury einfügen',
    failed: 'Die Prüfung konnte nicht laufen. Versuche es gleich noch einmal.',
  },
  nl: {
    title: 'We controleren wat je hebt gedeeld',
    checking: 'De link wordt gecontroleerd…',
    checkingBody: 'Je hoeft niets te typen. Het resultaat verschijnt hieronder.',
    score: 'Risicoscore',
    why: 'Waarom',
    next: 'Wat je nu doet',
    safe: 'Veilig',
    suspicious: 'Verdacht',
    dangerous: 'Gevaarlijk',
    unknown: 'Niet te controleren',
    openApp: 'Sussbury openen',
    noLinkTitle: 'Er zat geen link in wat je deelde',
    noLinkBody: 'Sussbury controleert links. Het bericht kwam aan, maar bevat geen webadres om te controleren.',
    sharedText: 'Wat je deelde',
    signInTitle: 'Eén keer inloggen, daarna gaat het vanzelf',
    signInBody: 'Wat je deelde is op dit apparaat bewaard. Na het inloggen start de controle en verschijnt het resultaat hier.',
    signInCta: 'Inloggen en controleren',
    readingImage: 'De afbeelding wordt gelezen…',
    imagePrivacy: 'De afbeelding wordt één keer gelezen en niet bewaard.',
    imageNoText: 'We lazen geen duidelijke boodschap in deze afbeelding. Probeer een scherpere.',
    imageNotAPicture: 'Dit bestand is geen afbeelding. Open het niet en stuur het niet door.',
    iosTitle: 'De iPhone kan niet naar een webapp delen',
    iosBody: 'Safari staat niet toe dat een website in het deelmenu staat. Kopieer de link, open Sussbury en plak hem: dezelfde controle, één tik extra.',
    iosCta: 'Link in Sussbury plakken',
    failed: 'De controle kon niet lopen. Probeer het zo opnieuw.',
  },
};

const VERDICT_STYLE: Record<Verdict, { ring: string; text: string; chip: string }> = {
  safe: { ring: 'border-[var(--sussbury-safe)]/30', text: 'text-[var(--sussbury-safe-ink)]', chip: 'bg-[var(--sussbury-safe)]/10 text-[var(--sussbury-safe-ink)]' },
  suspicious: { ring: 'border-[var(--sussbury-text-muted)]/30', text: 'text-[var(--sussbury-text-muted)]', chip: 'bg-[var(--sussbury-text-muted)]/10 text-[var(--sussbury-text-muted)]' },
  dangerous: { ring: 'border-[var(--sussbury-danger)]/30', text: 'text-[var(--sussbury-danger-ink)]', chip: 'bg-[var(--sussbury-danger)]/10 text-[var(--sussbury-danger-ink)]' },
  unknown: { ring: 'border-[var(--sussbury-unknown)]/30', text: 'text-[var(--sussbury-unknown-ink)]', chip: 'bg-[var(--sussbury-unknown)]/10 text-[var(--sussbury-unknown-ink)]' },
};

interface Props {
  user: any;
  language: string;
}

export function ShareTargetPage({ user, language }: Props) {
  const lang = LANG_BY_NAME[language] ?? 'en';
  const copy = COPY[lang];

  const payload = useRef(readSharePayload(window.location.search));
  const sharedUrl = extractUrl(payload.current);
  const unsupported = shareTargetUnsupported(navigator.userAgent);

  const [state, setState] = useState<'idle' | 'checking' | 'done' | 'error'>('idle');
  const [verdict, setVerdict] = useState<Verdict>('unknown');
  const [score, setScore] = useState<number | null>(null);
  const [reasons, setReasons] = useState<string[]>([]);
  const [started, setStarted] = useState(false);
  // A picture shared from WhatsApp waits in the cache the service worker filled.
  const [sharedImage, setSharedImage] = useState<File | null>(null);
  const [imageNote, setImageNote] = useState<string | null>(null);
  const [imageStarted, setImageStarted] = useState(false);

  // A share that arrives before sign-in is kept, so the check can run by itself
  // once the session exists instead of making the person share again.
  useEffect(() => {
    if (!sharedUrl) return;
    if (!user) {
      try {
        localStorage.setItem(PENDING_SHARE_KEY, JSON.stringify({ url: sharedUrl, at: Date.now() }));
      } catch {
        /* storage full or blocked: the sign-in screen still explains what to do */
      }
      return;
    }
    try {
      localStorage.removeItem(PENDING_SHARE_KEY);
    } catch {
      /* nothing to clean up */
    }
  }, [sharedUrl, user]);

  const runCheck = useCallback(async () => {
    if (!sharedUrl || !user) return;
    setState('checking');
    try {
      const headers = await getAuthHeaders();
      const response = await fetch('/api/v1/scans/analyze', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          contentType: 'url',
          content: sharedUrl,
          language: lang,
        }),
      });
      if (!response.ok) {
        setState('error');
        return;
      }
      const data = await response.json();
      const scan = data?.scan ?? {};
      const evidence = data?.evidence ?? {};
      const nextVerdict: Verdict =
        scan.verdict === 'safe' || scan.verdict === 'suspicious' || scan.verdict === 'dangerous'
          ? scan.verdict
          : 'unknown';
      const signals: ScanSignal[] = Array.isArray(evidence.signals) ? (evidence.signals as ScanSignal[]) : [];
      const supporting = signals.filter((signal) => signal.severity !== 'info');

      let lines: string[];
      if (supporting.length > 0) {
        lines = renderReasons(supporting, language);
      } else {
        lines = renderReasons(
          signals.length > 0 ? signals : [{ code: 'NO_SIGNALS', severity: 'info' }],
          language,
        );
      }

      setVerdict(nextVerdict);
      setScore(typeof scan.riskScore === 'number' ? scan.riskScore : null);
      setReasons(lines.slice(0, 3));
      setState('done');
    } catch {
      setState('error');
    }
  }, [sharedUrl, user, lang, language]);

  // A picture arrives from the share sheet, not from the URL. It is read once,
  // the reading is shown, and the same message path answers.
  useEffect(() => {
    if (imageStarted || !user) return;
    let cancelled = false;
    void (async () => {
      const shared = await readSharedPayload();
      if (cancelled || !shared?.file) return;
      setImageStarted(true);
      setSharedImage(shared.file);
      setState('checking');
      const identity = await identifyFile(shared.file);
      if (identity.dangerous) {
        setVerdict('dangerous');
        setScore(95);
        setReasons(renderReasons(identity.findings as never, language).slice(0, 3));
        setImageNote(copy.imageNotAPicture);
        setState('done');
        await clearSharedPayload();
        return;
      }
      try {
        const headers = await getAuthHeaders();
        if (!headers.Authorization) {
          setState('error');
          return;
        }
        const read = await readImage(shared.file, headers.Authorization);
        if (read.kind === 'empty') {
          setImageNote(copy.imageNoText);
          setState('error');
          return;
        }
        const target =
          read.kind === 'qr'
            ? { contentType: 'url', content: read.url }
            : { contentType: 'message', content: read.text };
        const response = await fetch('/api/v1/scans/analyze', {
          method: 'POST',
          headers,
          body: JSON.stringify({ ...target, language: lang }),
        });
        const data = await response.json().catch(() => ({}));
        const scan = data?.scan ?? {};
        const signals: ScanSignal[] = Array.isArray(data?.evidence?.signals) ? data.evidence.signals : [];
        setVerdict(
          scan.verdict === 'safe' || scan.verdict === 'suspicious' || scan.verdict === 'dangerous'
            ? scan.verdict
            : 'unknown',
        );
        setScore(typeof scan.riskScore === 'number' ? scan.riskScore : null);
        setReasons(renderReasons(signals.filter((signal) => signal.severity !== 'info'), language).slice(0, 3));
        setImageNote(read.kind === 'qr' ? read.url : read.text);
        setState('done');
      } catch {
        setImageNote(copy.imageNoText);
        setState('error');
      } finally {
        await clearSharedPayload();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [imageStarted, user, language, lang, copy.imageNoText, copy.imageNotAPicture]);

  // One tap is the whole point: the check starts on its own.
  useEffect(() => {
    if (!sharedUrl || !user || started) return;
    setStarted(true);
    void runCheck();
  }, [sharedUrl, user, started, runCheck]);

  const verdictLabel = copy[verdict];
  const style = VERDICT_STYLE[verdict];

  const shell = (children: ReactNode) => (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="min-h-screen bg-[var(--sussbury-ground)] text-[var(--sussbury-text)] px-5 py-8">
      <div className="mx-auto w-full max-w-md">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-[var(--sussbury-accent)]/15 border border-[var(--sussbury-accent)]/30 flex items-center justify-center">
            <Share2 className="w-5 h-5 text-[var(--sussbury-accent)]" />
          </div>
          <p className="text-sm text-[var(--sussbury-text)]/60">Sussbury</p>
        </div>
        {children}
      </div>
    </div>
  );

  const linkCard = sharedUrl ? (
    <div className="rounded-2xl border border-[var(--sussbury-border)] bg-[var(--sussbury-ground)] px-4 py-3 mb-5">
      <p className="text-[11px] text-[var(--sussbury-text)]/40 mb-1 flex items-center gap-1">
        <Link2 className="w-3 h-3" /> {copy.sharedText}
      </p>
      <p className="text-sm text-[var(--sussbury-text)]/80 break-all">{sharedUrl}</p>
    </div>
  ) : null;

  // No link at all: nothing to check, and no pretending otherwise.
  if (!sharedUrl) {
    return shell(
      <>
        <h1 className="text-2xl font-normal mb-3">{copy.noLinkTitle}</h1>
        <p className="text-[var(--sussbury-text)]/60 text-sm leading-relaxed mb-5">{copy.noLinkBody}</p>
        {payload.current?.text || payload.current?.title ? (
          <div className="rounded-2xl border border-[var(--sussbury-border)] bg-[var(--sussbury-ground)] px-4 py-3 mb-5">
            <p className="text-[11px] text-[var(--sussbury-text)]/40 mb-1">{copy.sharedText}</p>
            <p className="text-sm text-[var(--sussbury-text)]/80 break-words">
              {(payload.current.text || payload.current.title).slice(0, 400)}
            </p>
          </div>
        ) : null}
        <a
          href="/"
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--sussbury-accent)] text-[var(--sussbury-ground)] font-normal px-4 py-3"
        >
          <ArrowLeft className="w-4 h-4" /> {copy.openApp}
        </a>
      </>,
    );
  }

  // iOS: say what the platform does instead of a flow that cannot exist.
  if (unsupported && !user) {
    return shell(
      <>
        <h1 className="text-2xl font-normal mb-3">{copy.iosTitle}</h1>
        <p className="text-[var(--sussbury-text)]/60 text-sm leading-relaxed mb-5">{copy.iosBody}</p>
        {linkCard}
        <a
          href="/"
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--sussbury-accent)] text-[var(--sussbury-ground)] font-normal px-4 py-3"
        >
          <ArrowLeft className="w-4 h-4" /> {copy.iosCta}
        </a>
      </>,
    );
  }

  if (!user) {
    return shell(
      <>
        <h1 className="text-2xl font-normal mb-3">{copy.signInTitle}</h1>
        <p className="text-[var(--sussbury-text)]/60 text-sm leading-relaxed mb-5">{copy.signInBody}</p>
        {linkCard}
        <a
          href="/"
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--sussbury-accent)] text-[var(--sussbury-ground)] font-normal px-4 py-3"
        >
          <LogIn className="w-4 h-4" /> {copy.signInCta}
        </a>
      </>,
    );
  }

  const Icon = verdict === 'safe' ? ShieldCheck : verdict === 'dangerous' ? ShieldAlert : ShieldQuestion;

  return shell(
    <>
      {linkCard}
      {state === 'checking' || state === 'idle' ? (
        <div className="rounded-2xl border border-[var(--sussbury-border)] bg-[var(--sussbury-ground)] p-5">
          <div className="flex items-center gap-3 mb-2">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--sussbury-accent)]" />
            <p className="font-normal">{copy.checking}</p>
          </div>
          <p className="text-sm text-[var(--sussbury-text)]/50">{copy.checkingBody}</p>
        </div>
      ) : state === 'error' ? (
        <div className="rounded-2xl border border-[var(--sussbury-unknown)]/30 bg-[var(--sussbury-unknown)]/5 p-5">
          <p className="font-normal text-[var(--sussbury-unknown-ink)] mb-1">{copy.unknown}</p>
          <p className="text-sm text-[var(--sussbury-text)]/60">{copy.failed}</p>
          <button
            onClick={() => void runCheck()}
            className="mt-4 rounded-xl bg-[var(--sussbury-ground)] px-4 py-2 text-sm font-normal"
          >
            {copy.checking.replace('…', '')}
          </button>
        </div>
      ) : (
        <>
          <div className={`rounded-2xl border ${style.ring} bg-[var(--sussbury-ground)] p-5 mb-4`}>
            <div className="flex items-center gap-3 mb-3">
              <Icon className={`w-7 h-7 ${style.text}`} />
              <p className={`text-xl font-normal ${style.text}`}>{verdictLabel}</p>
              {score !== null ? (
                <span className={`ml-auto text-xs px-2 py-1 rounded-full ${style.chip}`}>
                  {copy.score} {score}
                </span>
              ) : null}
            </div>
            {imageNote ? (
              <div className="rounded-xl border border-[var(--sussbury-border)] bg-[var(--sussbury-ground)] px-3 py-2 mb-3">
                <p className="text-[11px] text-[var(--sussbury-text)]/40 mb-1">{copy.sharedText}</p>
                <p className="text-[13px] text-[var(--sussbury-text)]/75 break-words whitespace-pre-wrap">{imageNote.slice(0, 400)}</p>
              </div>
            ) : null}
            {sharedImage ? (
              <p className="text-[11px] text-[var(--sussbury-text)]/40 mb-3">{copy.imagePrivacy}</p>
            ) : null}
            {reasons.length > 0 ? (
              <>
                <p className="text-[11px] text-[var(--sussbury-text)]/40 mb-2">{copy.why}</p>
                <ul className="space-y-2">
                  {reasons.map((line, index) => (
                    <li key={index} className="text-sm text-[var(--sussbury-text)]/75 leading-relaxed">
                      {line}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
          <a
            href="/"
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--sussbury-ground)] px-4 py-3 text-sm font-normal"
          >
            <ArrowLeft className="w-4 h-4" /> {copy.openApp}
          </a>
        </>
      )}
    </>,
  );
}
