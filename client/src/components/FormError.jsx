// Form-level (server) error banner. Renders nothing when empty.
// role="alert" announces it to assistive technology as soon as it appears.

export default function FormError({ message = '' }) {
  if (!message) {
    return null;
  }
  return (
    <div className="form-error" role="alert">
      {message}
    </div>
  );
}
