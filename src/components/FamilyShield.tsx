import React, { useState, useEffect, useRef } from 'react';
import { Phone, Trash2, Plus, ShieldAlert, Loader2, Users, AlertTriangle } from 'lucide-react';
import { AppLanguage } from '../constants/translations';
import supabase from '../lib/supabase';
import { ShieldMark } from './ShieldMark';
import { formatWhen } from '../lib/when';

// The family screen does three things, and only three: it holds the numbers the
// person would call in an emergency, it records an SOS when they press it, and
// it shows the alerts recorded for the people they look after. It shows no
// score, no count and no figure it did not read from the database: a family
// safety page that invents a "96%" is worse than one that says nothing.

interface FamilyShieldProps {
  language: Exclude<AppLanguage, 'Auto'>;
}

interface TrustedContact {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  email: string;
}

interface SeniorAlert {
  id: string;
  title: string;
  desc: string;
  time: string;
}

interface Senior {
  id: string;
  name: string;
  alerts: SeniorAlert[];
}

const COPY = {
  en: {
    title: 'Family',
    lede: 'The people you call first, and the SOS that reaches them.',
    sosTitle: 'If you feel unsafe',
    sosBody: 'Press the button. You get five seconds to cancel, then the alert is recorded for your guardian.',
    sosButton: 'Alert my family',
    sosCounting: 'Recording the alert in',
    sosCancel: 'Cancel',
    sosSent: 'The alert was recorded for your guardian.',
    sosFailed: 'No guardian is linked to this account, so nothing was sent. Call the numbers below.',
    sosCallNow: 'Call them now',
    circle: 'Your circle',
    circleEmpty: 'Nobody added yet. Add one number at least, so the SOS has somewhere to go.',
    circleLoading: 'Loading your circle…',
    circleError: 'Could not reach your circle. Nothing was saved. Try again.',
    addTitle: 'Add someone',
    addName: 'Name',
    addNamePlaceholder: 'e.g. Hassan, my uncle',
    addRelation: 'Who they are to you',
    addRelationPlaceholder: 'e.g. brother, daughter, doctor',
    addPhone: 'Phone number',
    addPhonePlaceholder: '+212 6…',
    addEmail: 'Email (optional)',
    addSubmit: 'Add',
    call: 'Call',
    remove: 'Remove',
    watching: 'People you look after',
    linkTitle: 'Link a family account',
    linkLede: 'A link takes both sides: one person creates an invite, the other accepts it from their own account.',
    inviteEmailLabel: 'Their email',
    inviteSubmit: 'Create an invite',
    inviteWorking: 'Working…',
    inviteCodeLabel: 'Send them this code',
    inviteHint: 'Six characters. They open Family, type the code and accept. It lasts seven days.',
    inviteCopy: 'Copy',
    inviteCopied: 'Copied',
    acceptLabel: 'Have a code?',
    acceptPlaceholder: 'The six-character code',
    acceptSubmit: 'Accept the invite',
    acceptDone: 'Linked to {name}.',
    acceptNoName: 'The link was made.',
    linkFailed: 'This invite is not usable.',
    noAlerts: 'No alerts recorded.',
    sosAlert: 'SOS pressed',
    threatAlert: 'Alert recorded',
  },
  ar: {
    title: 'العائلة',
    lede: 'من تتصل بهم أولاً، والاستغاثة التي تصل إليهم.',
    sosTitle: 'إذا شعرت بالخطر',
    sosBody: 'اضغط الزر. لديك خمس ثوانٍ للإلغاء، ثم يُسجَّل التنبيه لدى وليّك.',
    sosButton: 'أبلغ العائلة',
    sosCounting: 'يُسجَّل التنبيه بعد',
    sosCancel: 'إلغاء',
    sosSent: 'سُجّل التنبيه لدى وليّك.',
    sosFailed: 'لا يوجد وليّ مرتبط بهذا الحساب، لذلك لم يُرسل شيء. اتصل بالأرقام أدناه.',
    sosCallNow: 'اتصل بهم الآن',
    circle: 'دائرتك',
    circleEmpty: 'لم تُضف أحداً بعد. أضف رقماً واحداً على الأقل حتى تصل الاستغاثة إلى أحد.',
    circleLoading: 'جارٍ تحميل دائرتك…',
    circleError: 'تعذر الوصول إلى دائرتك. لم يُحفظ شيء. أعد المحاولة.',
    addTitle: 'أضف شخصاً',
    addName: 'الاسم',
    addNamePlaceholder: 'مثلاً: خالي حسن',
    addRelation: 'صلته بك',
    addRelationPlaceholder: 'مثلاً: أخي، ابنتي، الطبيب',
    addPhone: 'الهاتف',
    addPhonePlaceholder: '+212 6…',
    addEmail: 'البريد الإلكتروني (اختياري)',
    addSubmit: 'أضف',
    call: 'اتصل',
    remove: 'احذف',
    watching: 'من تحميهم',
    linkTitle: 'ربط حساب من العائلة',
    linkLede: 'الربط يحتاج الطرفين: أحدهم ينشئ دعوة، والآخر يقبلها من حسابه.',
    inviteEmailLabel: 'بريده الإلكتروني',
    inviteSubmit: 'أنشئ دعوة',
    inviteWorking: 'جارٍ العمل…',
    inviteCodeLabel: 'أرسل إليه هذا الرمز',
    inviteHint: 'ستة أحرف. يفتح «العائلة»، ويكتب الرمز، ويقبل. الدعوة صالحة سبعة أيام.',
    inviteCopy: 'نسخ',
    inviteCopied: 'نُسخ',
    acceptLabel: 'لديك رمز؟',
    acceptPlaceholder: 'رمز الدعوة، ستة أحرف',
    acceptSubmit: 'اقبل الدعوة',
    acceptDone: 'تم الربط بـ {name}.',
    acceptNoName: 'تم الربط.',
    linkFailed: 'هذه الدعوة غير صالحة للاستعمال.',
    noAlerts: 'لم يُسجَّل أي تنبيه.',
    sosAlert: 'استغاثة',
    threatAlert: 'تنبيه مسجل',
  },
};

export const FamilyShield = ({ language }: FamilyShieldProps) => {
  const c = language === 'Arabic' ? COPY.ar : COPY.en;

  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [contactsState, setContactsState] = useState<'loading' | 'ready' | 'error'>('loading');

  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [adding, setAdding] = useState(false);

  const [sos, setSos] = useState<'idle' | 'counting' | 'sent' | 'failed'>('idle');
  const [count, setCount] = useState(5);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [seniors, setSeniors] = useState<Senior[]>([]);

  // Linking a family account: an invite from one side, an acceptance from the
  // other. Neither call can attach an account that did not accept, and every
  // failure shows the same sentence, so a wrong code and a used one read alike.
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteState, setInviteState] = useState<'idle' | 'working' | 'done' | 'failed'>('idle');
  const [copied, setCopied] = useState(false);
  const [acceptCode, setAcceptCode] = useState('');
  const [acceptState, setAcceptState] = useState<'idle' | 'working' | 'done' | 'failed'>('idle');
  const [acceptName, setAcceptName] = useState('');

  const createInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (inviteState === 'working') return;
    setInviteState('working');
    setInviteToken('');
    setCopied(false);
    try {
      // The generated Database type has no Functions section, so rpc is typed
      // with never arguments; the call itself is the plain PostgREST one.
      const { data, error } = await (supabase as any).rpc('create_family_invite', { p_email: inviteEmail.trim() });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.token) throw new Error('no token');
      setInviteToken(String(row.token));
      setInviteCode(String(row.code ?? ''));
      setInviteState('done');
    } catch {
      setInviteState('failed');
    }
  };

  const acceptInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (acceptState === 'working') return;
    setAcceptState('working');
    try {
      const { data, error } = await (supabase as any).rpc('accept_family_invite', { p_token: acceptCode.trim() });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      setAcceptName(String(row?.guardian_name ?? ''));
      setAcceptState('done');
    } catch {
      setAcceptState('failed');
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setContactsState('ready'); return; }
      const { data, error } = await (supabase.from('trusted_contacts') as any)
        .select('id, name, relationship, phone, email')
        .order('created_at', { ascending: true });
      if (cancelled) return;
      if (error) { setContactsState('error'); return; }
      setContacts((data ?? []) as TrustedContact[]);
      setContactsState('ready');
    })();
    return () => { cancelled = true; };
  }, []);

  // The alerts recorded for the people this account guards, and nothing else.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: list, error } = await supabase
        .from('profiles')
        .select('id, full_name')
        .eq('guardian_id', user.id);
      if (error || !list || list.length === 0 || cancelled) return;

      const withAlerts: Senior[] = await Promise.all(
        (list as any[]).map(async (row) => {
          const { data: alerts } = await supabase
            .from('family_alerts')
            .select('id, alert_type, message, created_at')
            .eq('senior_id', row.id)
            .order('created_at', { ascending: false })
            .limit(10);
          return {
            id: row.id,
            name: row.full_name || c.watching,
            alerts: ((alerts ?? []) as any[]).map((a) => ({
              id: a.id,
              title: a.alert_type === 'sos_manual' ? c.sosAlert : c.threatAlert,
              desc: a.message || '',
              time: formatWhen(a.created_at, language),
            })),
          };
        }),
      );
      if (!cancelled) setSeniors(withAlerts);
    })();
    return () => { cancelled = true; };
  }, [c.watching]);

  const addContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || adding) return;
    setAdding(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setContactsState('error'); setAdding(false); return; }
    const { data, error } = await (supabase.from('trusted_contacts') as any)
      .insert({
        owner_id: user.id,
        name: name.trim(),
        relationship: relationship.trim() || null,
        phone: phone.trim(),
        email: email.trim() || null,
      })
      .select('id, name, relationship, phone, email')
      .single();
    setAdding(false);
    if (error || !data) { setContactsState('error'); return; }
    setContactsState('ready');
    setContacts((prev) => [...prev, data as TrustedContact]);
    setName(''); setRelationship(''); setPhone(''); setEmail('');
  };

  const removeContact = async (id: string) => {
    const { error } = await (supabase.from('trusted_contacts') as any).delete().eq('id', id);
    if (error) { setContactsState('error'); return; }
    setContacts((prev) => prev.filter((row) => row.id !== id));
  };

  const recordSos = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setSos('failed'); return; }
    const { data: profile } = await supabase
      .from('profiles')
      .select('guardian_id, full_name')
      .eq('id', user.id)
      .single();
    const guardianId = (profile as any)?.guardian_id;
    if (!guardianId) { setSos('failed'); return; }
    const { error } = await (supabase.from('family_alerts') as any).insert({
      senior_id: user.id,
      guardian_id: guardianId,
      alert_type: 'sos_manual',
      message: `${(profile as any)?.full_name || 'Sussbury'} pressed SOS.`,
      is_read: false,
    });
    setSos(error ? 'failed' : 'sent');
  };

  useEffect(() => {
    if (sos !== 'counting') return;
    if (count === 0) { setSos('idle'); void recordSos(); return; }
    timerRef.current = setTimeout(() => setCount((n) => n - 1), 1000);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [sos, count]);

  const startSos = () => { setCount(5); setSos('counting'); };
  const cancelSos = () => { if (timerRef.current) clearTimeout(timerRef.current); setSos('idle'); setCount(5); };

  const field =
    'w-full rounded-xl border border-[var(--sussbury-hero-border)] bg-white/[0.06] px-4 py-3 text-sm text-[var(--sussbury-hero-text)] placeholder:text-[var(--sussbury-hero-faint)] focus:border-[rgba(168,217,108,0.55)] focus:outline-none';

  const badge = (tone: 'neutral' | 'safe' | 'pending' | 'alert', Icon: typeof Users) => (
    <span className={`family-badge family-badge--${tone}`}>
      <Icon className="h-4 w-4" />
    </span>
  );

  const heading = 'text-sm font-medium text-[var(--sussbury-hero-text)]';

  return (
    <div
      className="family-field relative -mx-4 -mb-28 -mt-6 overflow-hidden px-4 pb-28 pt-6 sm:mx-0 sm:-mb-8 sm:mt-0 sm:rounded-[32px] sm:px-8"
      dir={language === 'Arabic' ? 'rtl' : 'ltr'}
    >
      <div className="scan-sky pointer-events-none absolute inset-x-0 -top-[69px] h-[620px]" aria-hidden="true" />

      <div className="relative mx-auto max-w-2xl space-y-5">
        <header className="pb-1 pt-2 text-center">
          <ShieldMark className="mx-auto h-12 w-auto" />
          <h1 className="mt-3 text-[28px] leading-tight tracking-tight text-[var(--sussbury-hero-text)]">{c.title}</h1>
          <p className="mx-auto mt-2 max-w-[36ch] text-sm leading-relaxed text-[var(--sussbury-hero-muted)]">{c.lede}</p>
        </header>

        {/* The SOS: one button, a countdown you can stop, and an honest result. */}
        <section className="family-card family-card--alert">
          <div className="flex items-start gap-3">
            {badge('alert', AlertTriangle)}
            <div className="min-w-0 flex-1">
              <h2 className={heading}>{c.sosTitle}</h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--sussbury-hero-muted)]">{c.sosBody}</p>
            </div>
          </div>

          {sos === 'counting' ? (
            <button
              onClick={cancelSos}
              className="mt-4 flex w-full flex-col items-center gap-2 rounded-2xl border border-[var(--sussbury-hero-border)] bg-white/[0.08] px-4 py-6 text-[var(--sussbury-hero-text)]"
            >
              <span className="text-xs text-[var(--sussbury-hero-muted)]">{c.sosCounting}</span>
              <span className="text-4xl font-semibold tabular-nums">{count}</span>
              <span className="text-xs underline">{c.sosCancel}</span>
            </button>
          ) : (
            <button
              onClick={startSos}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--sussbury-danger)] px-4 py-4 text-base font-medium text-white"
            >
              <AlertTriangle className="h-5 w-5" />
              {c.sosButton}
            </button>
          )}

          {sos === 'sent' && (
            <p className="mt-3 rounded-xl border border-[rgba(168,217,108,0.30)] bg-[rgba(168,217,108,0.10)] px-4 py-3 text-xs text-[var(--sussbury-hero-safe-ink)]">
              {c.sosSent}
            </p>
          )}
          {sos === 'failed' && (
            <div className="mt-3 space-y-2">
              <p className="rounded-xl border border-[rgba(226,86,86,0.32)] bg-[rgba(226,86,86,0.10)] px-4 py-3 text-xs text-[var(--sussbury-hero-danger-ink)]">
                {c.sosFailed}
              </p>
              <p className="text-[11px] text-[var(--sussbury-hero-muted)]">{c.sosCallNow}</p>
              <div className="flex flex-wrap gap-2">
                {contacts.map((contact) => (
                  <a
                    key={contact.id}
                    href={`tel:${contact.phone}`}
                    className="flex items-center gap-2 rounded-xl border border-[var(--sussbury-hero-border)] bg-white/[0.05] px-4 py-3 text-sm text-[var(--sussbury-hero-text)]"
                  >
                    <Phone className="h-4 w-4" />
                    {contact.name}
                  </a>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* The circle: the numbers the SOS can reach. A link that exists is
            green here, the same green that means safe on the check screen. */}
        <section className="family-card family-card--safe space-y-3">
          <div className="flex items-center gap-3">
            {badge('safe', Users)}
            <h2 className={heading}>{c.circle}</h2>
          </div>

          {contactsState === 'loading' && (
            <p className="flex items-center gap-2 text-xs text-[var(--sussbury-hero-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              {c.circleLoading}
            </p>
          )}

          {contactsState === 'error' && (
            <p className="rounded-xl border border-[rgba(226,86,86,0.32)] bg-[rgba(226,86,86,0.10)] px-4 py-3 text-xs text-[var(--sussbury-hero-danger-ink)]">
              {c.circleError}
            </p>
          )}

          {contactsState === 'ready' && contacts.length === 0 && (
            <p className="rounded-xl border border-dashed border-[var(--sussbury-hero-border)] px-4 py-4 text-xs leading-relaxed text-[var(--sussbury-hero-muted)]">
              {c.circleEmpty}
            </p>
          )}

          {contacts.length > 0 && (
            <ul className="space-y-2">
              {contacts.map((contact) => (
                <li
                  key={contact.id}
                  className="flex items-center gap-3 rounded-xl border border-[var(--sussbury-hero-border)] bg-white/[0.05] px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-[var(--sussbury-hero-text)]">{contact.name}</p>
                    <p dir="ltr" className="truncate text-xs tabular-nums text-[var(--sussbury-hero-muted)]">{contact.phone}</p>
                    {contact.relationship && (
                      <p className="truncate text-[11px] text-[var(--sussbury-hero-faint)]">{contact.relationship}</p>
                    )}
                  </div>
                  <a
                    href={`tel:${contact.phone}`}
                    aria-label={c.call}
                    className="rounded-lg border border-[var(--sussbury-hero-border)] p-2 text-[var(--sussbury-hero-muted)]"
                  >
                    <Phone className="h-4 w-4" />
                  </a>
                  <button
                    onClick={() => removeContact(contact.id)}
                    aria-label={c.remove}
                    className="rounded-lg p-2 text-[var(--sussbury-hero-danger-ink)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Adding someone: four fields, saved only if the database took them. */}
        <section className="family-card space-y-3">
          <div className="flex items-center gap-3">
            {badge('neutral', Plus)}
            <h2 className={heading}>{c.addTitle}</h2>
          </div>
          <form onSubmit={addContact} className="space-y-2">
            <input className={field} placeholder={c.addNamePlaceholder} aria-label={c.addName} value={name} onChange={(e) => setName(e.target.value)} />
            <input className={field} placeholder={c.addRelationPlaceholder} aria-label={c.addRelation} value={relationship} onChange={(e) => setRelationship(e.target.value)} />
            <input className={field} dir="ltr" type="tel" placeholder={c.addPhonePlaceholder} aria-label={c.addPhone} value={phone} onChange={(e) => setPhone(e.target.value)} />
            <input className={field} dir="ltr" type="email" placeholder={c.addEmail} aria-label={c.addEmail} value={email} onChange={(e) => setEmail(e.target.value)} />
            <button
              type="submit"
              disabled={adding || !name.trim() || !phone.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F6F7F4] px-4 py-3 text-sm font-medium text-[#101C2C] disabled:bg-white/[0.08] disabled:text-[var(--sussbury-hero-faint)]"
            >
              {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {c.addSubmit}
            </button>
          </form>
        </section>

        {/* The link: one side creates, the other accepts. Waiting is amber, the
            same amber that means "not decided yet" on the check screen. */}
        <section className="family-card family-card--pending space-y-3">
          <div className="flex items-center gap-3">
            {badge('pending', ShieldAlert)}
            <h2 className={heading}>{c.linkTitle}</h2>
          </div>
          <p className="text-xs leading-relaxed text-[var(--sussbury-hero-muted)]">{c.linkLede}</p>

          <form onSubmit={createInvite} className="space-y-2">
            <label htmlFor="invite-email" className="block text-xs text-[var(--sussbury-hero-muted)]">{c.inviteEmailLabel}</label>
            <input
              id="invite-email"
              dir="ltr"
              type="email"
              inputMode="email"
              className={field}
              placeholder="name@example.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
            <button
              type="submit"
              disabled={inviteState === 'working' || !inviteEmail.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F6F7F4] px-4 py-3 text-sm font-medium text-[#101C2C] disabled:bg-white/[0.08] disabled:text-[var(--sussbury-hero-faint)]"
            >
              {inviteState === 'working' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {inviteState === 'working' ? c.inviteWorking : c.inviteSubmit}
            </button>
          </form>

          {inviteState === 'done' && inviteToken && (
            <div className="space-y-2 rounded-xl border border-[rgba(221,170,69,0.36)] bg-[rgba(221,170,69,0.09)] p-4">
              <p className="text-xs text-[var(--sussbury-hero-unknown-ink)]">{c.inviteCodeLabel}</p>
              {/* A code is read and copied left to right, even in an Arabic page.
                  Six characters, spaced, because this one gets read out loud. */}
              <p dir="ltr" className="select-all rounded-lg bg-black/30 p-4 text-center text-2xl font-medium tracking-[0.35em] tabular-nums text-[var(--sussbury-hero-text)]">
                {inviteCode || inviteToken}
              </p>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(inviteCode || inviteToken);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
                className="w-full rounded-xl border border-[var(--sussbury-hero-border)] px-4 py-3 text-sm text-[var(--sussbury-hero-text)]"
              >
                {copied ? c.inviteCopied : c.inviteCopy}
              </button>
              <p className="text-xs leading-relaxed text-[var(--sussbury-hero-muted)]">{c.inviteHint}</p>
            </div>
          )}
          {inviteState === 'failed' && (
            <p role="alert" className="text-sm text-[var(--sussbury-hero-danger-ink)]">{c.linkFailed}</p>
          )}

          <form onSubmit={acceptInvite} className="space-y-2 border-t border-[var(--sussbury-hero-border)] pt-3">
            <label htmlFor="invite-code" className="block text-xs text-[var(--sussbury-hero-muted)]">{c.acceptLabel}</label>
            <input
              id="invite-code"
              dir="ltr"
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              maxLength={36}
              autoCorrect="off"
              className={field}
              placeholder={c.acceptPlaceholder}
              value={acceptCode}
              onChange={(e) => setAcceptCode(e.target.value)}
            />
            <button
              type="submit"
              disabled={acceptState === 'working' || !acceptCode.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--sussbury-hero-border)] px-4 py-3 text-sm text-[var(--sussbury-hero-text)] disabled:opacity-40"
            >
              {acceptState === 'working' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {acceptState === 'working' ? c.inviteWorking : c.acceptSubmit}
            </button>
            {acceptState === 'done' && (
              <p className="text-sm text-[var(--sussbury-hero-safe-ink)]">
                {(acceptName ? c.acceptDone.replace('{name}', acceptName) : c.acceptNoName)}
              </p>
            )}
            {acceptState === 'failed' && (
              <p role="alert" className="text-sm text-[var(--sussbury-hero-danger-ink)]">{c.linkFailed}</p>
            )}
          </form>
        </section>

        {/* Only shown when the account actually guards someone. An alert is red,
            the same red that means dangerous on the check screen. */}
        {seniors.length > 0 && (
          <section className="family-card family-card--alert space-y-3">
            <div className="flex items-center gap-3">
              {badge('alert', ShieldAlert)}
              <h2 className={heading}>{c.watching}</h2>
            </div>
            {seniors.map((senior) => (
              <div key={senior.id} className="rounded-xl border border-[var(--sussbury-hero-border)] bg-white/[0.05] p-4">
                <p className="text-sm text-[var(--sussbury-hero-text)]">{senior.name}</p>
                {senior.alerts.length === 0 ? (
                  <p className="mt-1 text-xs text-[var(--sussbury-hero-muted)]">{c.noAlerts}</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {senior.alerts.map((alert) => (
                      <li key={alert.id} className="flex items-start gap-2 text-xs">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sussbury-hero-danger-ink)]" />
                        <div className="min-w-0">
                          <p className="text-[var(--sussbury-hero-text)]">{alert.title}</p>
                          {alert.desc && <p className="text-[var(--sussbury-hero-muted)]">{alert.desc}</p>}
                          <p dir="auto" className="mt-0.5 text-[10px] tabular-nums text-[var(--sussbury-hero-faint)]">{alert.time}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
};
