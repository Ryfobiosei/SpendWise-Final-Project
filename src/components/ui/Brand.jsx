import { Link } from 'react-router'

export default function Brand({ to = '/', compact = false, onClick }) {
  return (
    <Link
      className={`brand${compact ? ' brand-compact' : ''}`}
      to={to}
      onClick={onClick}
      aria-label="SpendWise home"
    >
      <img className="brand-symbol" src="/spendwise-wallet.png" alt="" aria-hidden="true" />
      <span>
        spend<span className="brand-accent">wise</span>
      </span>
    </Link>
  )
}
