// Primary form submit button with a loading affordance.
// While `loading`, the button is disabled (preventing duplicate submits)
// and shows a small CSS spinner next to the label.

export default function SubmitButton({ loading = false, disabled = false, children, className = '' }) {
  return (
    <button
      type="submit"
      className={`submit-button ${className}`.trim()}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? <span className="spinner" aria-hidden="true" /> : null}
      <span>{children}</span>
    </button>
  );
}
