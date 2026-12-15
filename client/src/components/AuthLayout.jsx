// Centered card layout for the public auth pages (login / register).
// Renders the API Sentinel brand above the card so both pages share one
// professional, DEA-consistent frame.

export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="auth-page">
      <div className="auth-shell">
        <div className="auth-brand" aria-hidden="true">
          <span className="brand-mark">AS</span>
          <span className="brand-name">API Sentinel</span>
        </div>

        <section className="auth-card" aria-labelledby="auth-title">
          <h1 id="auth-title" className="auth-title">
            {title}
          </h1>
          {subtitle ? <p className="auth-subtitle">{subtitle}</p> : null}
          {children}
        </section>

        {footer ? <div className="auth-footer-note">{footer}</div> : null}
      </div>
    </div>
  );
}
