import { useState } from 'react';
import { showToast } from '../components/Toast';
import SakugaButton from '../components/SakugaButton';

interface Tpl {
  id: string;
  name: string;
  when: string;
  subject: string;
  body: string;
}

const TEMPLATES: Tpl[] = [
  {
    id: 'report',
    name: 'Report .md',
    when: 'Skeleton laporan yang dibaca parser email — isi semua H2, jangan hapus heading.',
    subject: '',
    body: `# <Judul vuln> — <asset>

- **Researcher:** 0xrzbal <0xrzbal@gmail.com>
- **Date:** <Hari, DD Bulan YYYY>
- **Severity:** <Critical|High|Medium|Low>
- **Weakness:** CWE-<id> / <nama weakness>

## Summary

<2-3 kalimat: apa yang salah, di mana, dan akibatnya kalau dieksploitasi.>

## Affected Asset

<URL / host / endpoint / bundle / contract address>

## Steps to Reproduce

1. <langkah 1 — request/command persis, siap copy-paste>
2. <langkah 2>
3. <langkah 3>

## Observed Response

\`\`\`
<raw HTTP response / output asli, apa adanya>
\`\`\`

## CWE

- CWE-<id> — <nama>

## CVSS 3.1

<LEVEL> <score> (CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N)
= <score> (<Level>)

## Impact

1. <dampak konkret: data apa, siapa korbannya, apa yang bisa dilakukan attacker>
2. <dampak bisnis / teknis turunan>

## Remediation

<perbaikan spesifik: validasi di endpoint mana, config apa, patch apa.>

## Verification

<bukti reproduksi: timestamp temuan, jumlah percobaan, cara cek setelah patch.>
`,
  },
  {
    id: 'review',
    name: '[BB REVIEW]',
    when: 'Email gate ke 0xrzbal sebelum submit ke vendor. Tidak pernah dikirim ke vendor.',
    subject: '[BB REVIEW] <target> <vuln>',
    body: `BUG BOUNTY - INTERNAL REVIEW DRAFT
=================================

Target   : <program / target>
Finding  : <judul temuan>
Asset    : <asset>
Endpoint : <endpoint>
CWE      : CWE-<id> <nama>
CVSS 3.1 : <score> (<Level>)
Severity : <Critical|High|Medium|Low>
Status   : awaiting approval (not sent to vendor)

SUMMARY
-------
<2-3 kalimat ringkas: apa yang salah dan akibatnya.>

REPRODUCTION
------------
1. <langkah + request persis>
2. <langkah>

OBSERVED RESPONSE
-----------------
<raw response asli>

IMPACT
------
1. <dampak konkret>
2. <dampak turunan>

REMEDIATION
-----------
<perbaikan spesifik>

VERIFICATION
------------
<bukti reproduksi + timestamp WIB>

---
Reply acc in chat to release to <vendor>, or tell me what to change.
Full report attached.
`,
  },
  {
    id: 'vendor',
    name: 'Vendor submit',
    when: 'Email ke vendor / security@ setelah user acc. Profesional, tanpa framing review.',
    subject: '<asset> — <vuln> (<Severity>, CWE-<id>)',
    body: `SECURITY VULNERABILITY REPORT
=============================

Hello <Vendor> team,

While reviewing your bug bounty program, I identified <vuln> in <asset>. Details below; the full report is attached.

Severity : <Critical|High|Medium|Low> — CVSS 3.1 <score> (<Level>)
CWE      : CWE-<id> <nama>
Tested on: <Hari, DD Bulan YYYY>

SUMMARY
-------
<2-3 kalimat: apa yang salah, di mana, akibatnya.>

AFFECTED ASSET
--------------
<URL / host / endpoint>

REPRODUCTION
------------
1. <langkah + request persis>
2. <langkah>

OBSERVED RESPONSE
-----------------
<raw response asli>

IMPACT
------
1. <dampak konkret>
2. <dampak turunan>

REMEDIATION
-----------
<perbaikan spesifik>

VERIFICATION
------------
<bukti reproduksi + timestamp WIB>

Full report attached as <file.md>.
Happy to provide raw HTTP captures, a scripted repro, or any follow-up.

Best regards,
0xrzbal — 0xrzbal@gmail.com
`,
  },
  {
    id: 'followup',
    name: 'Follow-up',
    when: 'Chase vendor yang belum balas (7-14 hari). Balas di thread email asli.',
    subject: 'Re: <subject email asli> — follow-up',
    body: `Hello <Vendor> team,

Following up on the report I sent on <Hari, DD Bulan YYYY> pukul <HH:MM> WIB regarding <vuln> on <asset>.

Just checking whether the finding has been triaged, and if there is an ETA for remediation. Happy to provide a scripted reproduction, raw HTTP capture, or a short call if that speeds up validation.

For reference, the original report is attached again below.

Best regards,
0xrzbal — 0xrzbal@gmail.com
`,
  },
];

export default function EmailTemplatesTool() {
  const [active, setActive] = useState(TEMPLATES[0].id);
  const [wrap, setWrap] = useState(true);
  const tpl = TEMPLATES.find(t => t.id === active) || TEMPLATES[0];

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} disalin`, 'success');
    } catch (e) {
      // clipboard API butuh secure context + gesture; fallback textarea
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast(`${label} disalin`, 'success');
      } catch {
        showToast('Gagal menyalin', 'error');
      }
    }
  };

  return (
    <>
      <div className="tools-grid" style={{ marginBottom: 12 }}>
        {TEMPLATES.map(t => (
          <SakugaButton
            key={t.id}
            className={`sk-tile${active === t.id ? ' on' : ''}`}
            variant="secondary"
            ariaLabel={`Buka template ${t.name}`}
            onClick={() => setActive(t.id)}
          >
            <span className="tool-tile-icon">@</span>
            <span className="tool-tile-text">
              <span className="tool-tile-name">{t.name}</span>
              <span className="tool-tile-desc">{t.when}</span>
            </span>
          </SakugaButton>
        ))}
      </div>

      {tpl.subject && (
        <>
          <div className="section-title">Subject</div>
          <div className="card" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <code style={{ flex: 1, minWidth: 0, fontSize: 12, wordBreak: 'break-word', color: 'var(--text-secondary)' }}>{tpl.subject}</code>
            <SakugaButton className="sk-mini" ariaLabel="Salin subject" onClick={() => copy(tpl.subject, 'Subject')}>Copy</SakugaButton>
          </div>
        </>
      )}

      <div className="section-title">Body</div>
      <div className="card">
        <div className="result-toolbar">
          <span className="result-count">{tpl.name} · {tpl.body.length} char</span>
          <div className="result-actions">
            <SakugaButton className="sk-mini" variant="secondary" ariaLabel={wrap ? 'Matikan wrap' : 'Aktifkan wrap'} onClick={() => setWrap(v => !v)}>{wrap ? 'Wrap' : 'Nowrap'}</SakugaButton>
            <SakugaButton className="sk-mini" ariaLabel="Salin body" onClick={() => copy(tpl.body, 'Body')}>Copy</SakugaButton>
          </div>
        </div>
        <div className={`result-area${wrap ? '' : ' nowrap'}`}>{tpl.body}</div>
      </div>
    </>
  );
}
