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

interface SafepayError {
    error: {
        message: string,
        status: number
    }
}

import { Environment } from '../../types/environment';

export type DiscountBody = {
  dry_run: boolean;
  bin_discount: { cardscheme_id: string; bin: string };
};

export interface PayerAuthenticationProps {
  environment: Environment | string;
  tracker: string;
  authToken: string;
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
  imperativeRef: React.MutableRefObject<any>;
}
