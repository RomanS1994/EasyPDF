import { useI18n } from '@shared/app/i18n/useI18n.js';
import { primeLedgerCopy } from './primeOrderAccounting.js';
import './PrimeOperationalLedger.css';

export function PrimeOperationalLedger({ summary, showLegacyNotice = true }) {
  const { language } = useI18n();
  const t = primeLedgerCopy[language] || primeLedgerCopy.uk;
  if (!summary?.rows?.length && !summary?.unverifiedCount) return null;
  const locale = language === 'uk' ? 'uk-UA' : language === 'cs' ? 'cs-CZ' : 'en-GB';
  const amount = (minor, currency) => new Intl.NumberFormat(locale,{style:'currency',currency,currencyDisplay:'code'}).format(minor / 100);
  return <section className="primeOperationalLedger screenCard" aria-label={t.title}>
    <header><h2>{t.title}</h2><p>{showLegacyNotice ? `${t.legacy} ` : ''}{t.note}</p></header>
    <div className="primeOperationalLedger-grid">
      {summary.rows.map(row => <article key={`${row.state}:${row.currency}`}>
        <div className="primeOperationalLedger-heading"><strong>{t[row.state]}</strong><span>{row.currency} · {row.count} {t.count}</span></div>
        <dl><div><dt>{t.gross}</dt><dd>{amount(row.grossMinor,row.currency)}</dd></div>
          <div><dt>{t.fee}</dt><dd>{amount(row.commissionMinor,row.currency)}</dd></div>
          <div className="primeOperationalLedger-balance"><dt>{t.balance}</dt><dd>{amount(row.balanceMinor,row.currency)}</dd></div></dl>
      </article>)}
    </div>
    {summary.unverifiedCount > 0 && <p className="primeOperationalLedger-unverified">{t.unverified}: {summary.unverifiedCount}</p>}
  </section>;
}
