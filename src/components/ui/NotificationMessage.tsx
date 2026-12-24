import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

interface NotificationMessageProps {
  message?: string | null;
  kind?: 'error' | 'success' | 'warning' | 'info';
  actionLabel?: string;
  onAction?: () => void;
}

/** Display a state-driven message in the app's global notification area. */
const NotificationMessage = ({ message, kind = 'error', actionLabel, onAction }: NotificationMessageProps) => {
  const actionRef = useRef(onAction);
  actionRef.current = onAction;
  const hasAction = Boolean(actionLabel && onAction);
  useEffect(() => {
    if (!message) return;
    const id = toast[kind](message, {
      duration: hasAction ? 10000 : 6000,
      ...(hasAction ? { action: { label: actionLabel!, onClick: () => actionRef.current?.() } } : {}),
    });
    return () => { toast.dismiss(id); };
  }, [message, kind, actionLabel, hasAction]);
  return null;
};

export default NotificationMessage;
