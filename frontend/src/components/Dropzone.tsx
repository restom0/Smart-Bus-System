import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import { Icon, type IconName } from "./Icon";

/** Drag-and-drop or click to choose one file (model package, test set CSV). */
export function Dropzone({ accept, icon, title, hint, disabled, onFile }: {
  accept: string;
  icon: IconName;
  title: string;
  hint: string;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const open = () => {
    if (!disabled) input.current?.click();
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const file = event.dataTransfer.files[0];
    if (file && !disabled) onFile(file);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open();
    }
  };
  return (
    <div role="button" tabIndex={0} aria-disabled={disabled} className={`dropzone${over ? " is-over" : ""}`}
      onClick={open} onKeyDown={onKey} onDrop={onDrop} onDragLeave={() => setOver(false)}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}>
      <span className="empty-icon" style={{ background: "var(--primary-soft)", color: "var(--primary)" }}>
        <Icon name={icon} size={24} />
      </span>
      <strong style={{ fontSize: 16 }}>{title}</strong>
      <span className="muted" style={{ fontSize: 14 }}>{hint}</span>
      <input ref={input} type="file" accept={accept} hidden onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) onFile(file);
        event.target.value = "";
      }} />
    </div>
  );
}
