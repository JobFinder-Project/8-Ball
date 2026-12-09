/** Genuine errors only; synchronization of a changed turn is silent. */
export function ConnectionNotice({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div className="online-error" role="alert">
      {message}
      {onDismiss && (
        <button type="button" onClick={onDismiss}>
          Fechar
        </button>
      )}
    </div>
  );
}
