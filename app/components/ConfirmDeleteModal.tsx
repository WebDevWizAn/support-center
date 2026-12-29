export default function ConfirmDeleteModal({
  id,
  heading,
  body,
  confirmLabel,
  cancelLabel,
  loading = false,
  onConfirm,
}: {
  id: string;
  heading: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  loading?: boolean;
  onConfirm: () => void;
}) {
  return (
    <s-modal id={id} heading={heading} size="small">
      <s-text>{body}</s-text>
      <s-button
        slot="primary-action"
        variant="primary"
        tone="critical"
        loading={loading}
        disabled={loading}
        onClick={onConfirm}
      >
        {confirmLabel}
      </s-button>
      <s-button
        slot="secondary-actions"
        variant="secondary"
        disabled={loading}
        commandFor={id}
        command="--hide"
      >
        {cancelLabel}
      </s-button>
    </s-modal>
  );
}
