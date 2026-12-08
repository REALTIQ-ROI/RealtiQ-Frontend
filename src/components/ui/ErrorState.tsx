import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
}

const ErrorState = ({ message, onRetry }: ErrorStateProps) => {
  const retryRef = useRef(onRetry);
  retryRef.current = onRetry;
  const hasRetry = Boolean(onRetry);

  useEffect(() => {
    let notificationId: string | number;
    notificationId = toast.error(message, {
      duration: hasRetry ? 10_000 : 6_000,
      ...(hasRetry ? {
        action: {
          label: 'Retry',
          onClick: () => {
            toast.dismiss(notificationId);
            retryRef.current?.();
          },
        },
      } : {}),
    });

    return () => {
      toast.dismiss(notificationId);
    };
  }, [message, hasRetry]);

  return null;
};

export default ErrorState;
