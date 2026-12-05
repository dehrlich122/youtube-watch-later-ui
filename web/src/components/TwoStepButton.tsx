import { useEffect, useRef, useState } from "react";

interface TwoStepButtonProps {
  label: string;
  question: string;
  explanation: string;
  yes: string;
  keep: string;
  /** Called after the question closes; the caller says what happened (and takes focus with it). */
  onYes: () => void;
}

/**
 * A button that asks before it acts. Focus follows the person: the question opens on its "keep" button, and "keep"
 * hands focus back to the button that asked; after "yes" the caller moves focus to its message.
 */
export function TwoStepButton({ label, question, explanation, yes, keep, onYes }: TwoStepButtonProps) {
  const [asking, setAsking] = useState(false);
  const askRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const backToAsk = useRef(false);
  useEffect(() => {
    if (asking) keepRef.current?.focus();
    else if (backToAsk.current) {
      backToAsk.current = false;
      askRef.current?.focus();
    }
  }, [asking]);

  if (!asking) {
    return (
      <button type="button" ref={askRef} className="button" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <fieldset className="import__confirm">
      <legend>{question}</legend>
      <p>{explanation}</p>
      <button
        type="button"
        className="button button--primary"
        onClick={() => {
          setAsking(false);
          onYes();
        }}
      >
        {yes}
      </button>{" "}
      <button
        type="button"
        ref={keepRef}
        className="button"
        onClick={() => {
          backToAsk.current = true;
          setAsking(false);
        }}
      >
        {keep}
      </button>
    </fieldset>
  );
}
