import { ApiRequestError } from '../lib/axios';
import { userFacingMessage } from '../lib/userFacingMessage';

export const plainLanguageText = userFacingMessage;

/** Plain-language error text for display in the app. */
export const apiErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof ApiRequestError) {
    return userFacingMessage(error.message, { code: error.code, fallback });
  }
  return error instanceof Error ? userFacingMessage(error.message, { fallback }) : userFacingMessage(fallback);
};
