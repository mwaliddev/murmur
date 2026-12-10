import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { IconClose } from './Icons.jsx';

/**
 * @param {{
 *   title: string,
 *   description?: string,
 *   onClose: () => void,
 *   children: React.ReactNode,
 *   size?: 'small' | 'medium',
 * }} props
 */
export function Modal({ title, description, onClose, children, size = 'medium' }) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const previousFocus = useRef(/** @type {HTMLElement | null} */ (null));

  useEffect(() => {
    previousFocus.current = /** @type {HTMLElement | null} */ (document.activeElement);
    const panel = panelRef.current;
    const focusable = panel?.querySelector(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    /** @type {HTMLElement | null} */ (focusable)?.focus();
    const handleKey = (/** @type {KeyboardEvent} */ event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
      if (event.key !== 'Tab' || !panel) return;
      const nodes = [
        ...panel.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((node) => /** @type {HTMLElement} */ (node).offsetParent !== null);
      if (nodes.length === 0) return;
      const first = /** @type {HTMLElement} */ (nodes[0]);
      const last = /** @type {HTMLElement} */ (nodes[nodes.length - 1]);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = originalOverflow;
      previousFocus.current?.focus();
    };
  }, [onClose]);

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`modal-panel modal-${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        ref={panelRef}
      >
        <div className="modal-heading">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog">
            <IconClose />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
