import { SafepayAtom } from '../../types/atoms';
import { generateUUID } from '../../utils';
import { defineReactiveProperties } from '../../utils/funcs/defineReactiveProperties';

interface ImperativeRef {
  current: null | {
    submit: () => void;
    validate: () => void;
    fetchValidity: () => Promise<boolean>;
    clear: () => void;
  };
}

/**
 * Defines a custom web component (`<safepay-card-atom>`) for integrating Safepay card capture functionality within web pages.
 * This component encapsulates the logic for initializing and managing a Safepay Atom for card information capture,
 * exposing a set of methods for programmatic interaction. It leverages custom elements to provide a declarative API
 * for embedding and controlling the Safepay card input within a web application.
 *
 * @property {ImperativeRef} imperativeRef - A reference object that exposes methods to interact with the card input programmatically, including submit, validate, fetchValidity, and clear.
 *
 * @fires handleSafepayAtomsInitialized - Initializes the Safepay Atom once Safepay is ready or when the component is connected to the document.
 *
 * @listens connectedCallback - Lifecycle callback invoked when the component is added to the document's DOM.
 * @listens attributeChangedCallback - Lifecycle callback invoked when one of the component's observed attributes is added, removed, or changed.
 *
 * @method submit - Submits the card information if it has been entered.
 * @method validate - Validates the card information entered by the user.
 * @method fetchValidity - Returns a Promise that resolves to a boolean indicating whether the entered card information is valid.
 * @method clear - Clears the card information input fields.
 *
 * @example
 * <!-- Adding the CardCaptureAtom to your HTML -->
 * <script src="path/to/safepay.js"></script>
 * <safepay-card-atom id="myCardAtom" environment="sandbox" auth-token="yourAuthToken"></safepay-card-atom>
 *
 * <script>
 *   // Accessing the component and invoking methods
 *   const myCardAtom = document.getElementById('myCardAtom');
 *   myCardAtom.submit();
 * </script>
 */
export class CardCaptureAtom extends HTMLElement {
  private _atom: SafepayAtom;
  public imperativeRef: ImperativeRef;
  public inputStyle?: Record<string, string | number>;

  constructor() {
    super();

    this.handleSafepayAtomsInitialized = this.handleSafepayAtomsInitialized.bind(this);
  }

  handleSafepayAtomsInitialized(): void {
    this.id = this.id || `safepay-card-atom-${generateUUID()}`;

    this.imperativeRef = this.imperativeRef || { current: null };

    const props: Record<string, unknown> = {};
    CardCaptureAtom.componentProps.forEach((prop) => {
      if (prop in this) {
        props[prop] = this[prop];
      }
    });

    const atom = window.atoms.cardAtom(props, this.id);
    this._atom = atom;
  }

  connectedCallback(): void {
    this.handleSafepayAtomsInitialized();
  }

  attributeChangedCallback(name: string, oldValue: string, newValue: string): void {
    if (oldValue === newValue) return;

    const propName = CardCaptureAtom.attributeProps[name];
    if (propName) {
      this[propName] = newValue;
    }
  }

  submit(): void {
    this.imperativeRef.current?.submit?.();
  }

  validate(): void {
    this.imperativeRef.current?.validate?.();
  }

  fetchValidity(): Promise<boolean> | undefined {
    return this.imperativeRef.current?.fetchValidity?.();
  }

  clear(): void {
    this.imperativeRef.current?.clear?.();
  }

  /**
   * HTML attributes and the properties they set. Browsers lowercase attribute
   * names, so these must be kebab-case: a camelCase name such as `authToken`
   * would never match. Only string values belong here; callbacks and objects
   * (inputStyle, billing, discountBody, ...) must be set as properties.
   */
  static attributeProps: Record<string, string> = {
    environment: 'environment',
    'auth-token': 'authToken',
    'checkout-secret': 'checkoutSecret',
    tracker: 'tracker',
    'validation-event': 'validationEvent',
    'promo-code': 'promoCode',
  };

  static get observedAttributes(): string[] {
    return Object.keys(CardCaptureAtom.attributeProps);
  }

  static componentProps: string[] = [
    'environment',
    'authToken',
    'checkoutSecret',
    'tracker',
    'validationEvent',
    'inputStyle',
    'promoCode',
    'forcePromoCode',
    'onValidated',
    'onError',
    'onProceedToAuthentication',
    'onReady',
    'onDiscountApplied',
    'imperativeRef',
  ];
}

defineReactiveProperties(CardCaptureAtom, CardCaptureAtom.componentProps);
