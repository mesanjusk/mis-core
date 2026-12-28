import { getApiBase } from '../apiClient';

export function getPublicUpiPaymentAttempt(transactionRef) {
  return fetch(`${getApiBase()}/api/upi/public/${encodeURIComponent(transactionRef)}`)
    .then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.message || 'Unable to load payment request');
      }
      return data;
    });
}
