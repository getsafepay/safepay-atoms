interface PayerAuthData {
  tracker: string;
  request_id?: string;
  errorMessage?: string;
}

interface PayerAuthErrorData extends PayerAuthData {
  error: string;
}

interface PayerAuthSuccessData extends PayerAuthData {
  authorization?: string;
  payment_method?: string;
}

/**
 * Sent when the card issuer declined the payment (e.g. insufficient funds), as
 * opposed to an authentication or integration failure. Display-only: confirm
 * the final payment status server-side before acting on it.
 */
export interface PaymentDeclinedData {
  tracker: string;
  /** Issuer / network response code (ISO 8583), e.g. "51" for insufficient funds. */
  responseCode: string;
  /** Card network merchant advice code, when the issuer sent one. */
  merchantAdvice?: { code?: string; codeRaw?: string };
  /** Shopper-safe description of the decline. */
  errorMessage: string;
  request_id?: string;
}

/** Sent when a 3DS challenge hasn't finished within `authenticationTimeoutMs`. */
export interface PayerAuthenticationTimeoutData {
  tracker: string;
  /** The timeout that elapsed, in milliseconds. */
  timeoutMs: number;
}

interface Billing {
  street_1: string;
  street_2?: string;
  city: string;
  state?: string;
  country: string;
  postal_code?: string;
}

// The payer's contact details, sent with enrollment as payload.customer. On a
// Passport checkout without a named customer (a quick link), Safepay creates
// the payer's customer from them.
export interface Customer {
  first_name?: string;
  last_name?: string;
  email?: string;
  phone_number?: string;
  // ISO 3166-1 alpha-2 country of the contact details; the billing country
  // is used when it is missing.
  country?: string;
}

export interface SafepayError {
  error: {
    /** SafepayAPIError, SafepayAuthenticationError, and so on. */
    type?: string;
    message: string;
    status: number;
    /**
     * Safepay's error code, when it sent one, such as
     * invalid_checkout_secret or tracker_not_payable. A page that passes its
     * own Passport as authToken renews it on token_expired or invalid_token.
     */
    code?: string;
    /** Error details, such as a card decline's issuer response. */
    data?: unknown;
  };
}

import { Environment } from '../../types/environment';

export type DiscountBody = {
  dry_run: boolean;
  bin_discount: { cardscheme_id: string; bin: string };
};

export interface PayerAuthenticationProps {
  environment: Environment | string;
  tracker: string;
  /** A TBT or Passport. Not needed when checkoutSecret is set. */
  authToken?: string;
  /**
   * The checkout secret (cks_...) from your backend's tracker setup, in place
   * of an authToken: the drop gets a Passport v2 with it and renews it while
   * the checkout is open. When both are set, authToken is used.
   */
  checkoutSecret?: string;
  discountBody?: DiscountBody;
  deviceDataCollectionJWT: string;
  deviceDataCollectionURL: string;
  user?: string;
  customer?: Customer;
  billing?: Billing;
  authorizationOptions?: {
    do_capture?: boolean;
    do_card_on_file?: boolean;
  };
  onPayerAuthenticationFailure?: (data: PayerAuthErrorData) => void;
  onPayerAuthenticationSuccess?: (data: PayerAuthSuccessData) => void;
  onPayerAuthenticationRequired?: (data: PayerAuthData) => void;
  onPayerAuthenticationFrictionless?: (data: PayerAuthData) => void;
  onPayerAuthenticationUnavailable?: (data: PayerAuthData) => void;
  onSafepayError?: (data: SafepayError) => void;
  /**
   * Called when the issuer declined the payment. When provided, it is called
   * instead of `onPayerAuthenticationUnavailable` (frictionless) or
   * `onPayerAuthenticationFailure` (after a 3DS challenge) for that decline.
   * When not provided, declines are reported through those callbacks as before.
   */
  onPaymentDeclined?: (data: PaymentDeclinedData) => void;
  /**
   * Called once if a 3DS challenge started but no outcome arrived within
   * `authenticationTimeoutMs` (shopper abandoned it, or the connection dropped).
   */
  onPayerAuthenticationTimeout?: (data: PayerAuthenticationTimeoutData) => void;
  /**
   * How long to wait for a 3DS challenge outcome, in milliseconds, measured
   * from when the challenge is required. Defaults to 10 minutes. `0` disables it.
   */
  authenticationTimeoutMs?: number;
  imperativeRef: React.MutableRefObject<any>;
}
