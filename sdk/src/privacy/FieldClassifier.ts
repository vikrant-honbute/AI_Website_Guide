import type { FieldClassification } from '../types/privacy';

export const HOST_FIELD_CLASSIFICATION_ATTRIBUTE =
  'data-ai-journey-field-classification';

const HOST_CLASSIFICATIONS = new Set<FieldClassification>([
  'PUBLIC',
  'CONSENT_REQUIRED',
  'RESTRICTED',
]);
const NON_FIELD_INPUT_TYPES = new Set(['button', 'submit', 'reset', 'image']);
const RESTRICTED_INPUT_TYPES = new Set([
  'hidden',
  'password',
  'email',
  'tel',
  'url',
  'date',
  'datetime-local',
  'month',
  'week',
  'time',
  'file',
]);
const FORM_CONTROL_NAMES = new Set(['input', 'select', 'textarea']);
const FORM_CONTROL_ROLES = new Set([
  'textbox',
  'combobox',
  'listbox',
  'checkbox',
  'radio',
]);
const RESTRICTED_FIELD_PATTERN = new RegExp(
  [
    'password',
    'passcode',
    'one[\\s_-]*time',
    '\\botp\\b',
    '\\bpin\\b(?!\\s*code)',
    '\\bmpin\\b',
    '\\bcvv\\b',
    '\\bcvc\\b',
    'security[\\s_-]*code',
    '\\bpan\\b',
    'aadhaar',
    'aadhar',
    '\\bssn\\b',
    'social[\\s_-]*security',
    '\\bpassport\\b',
    '\\bkyc\\b',
    'tax[\\s_-]*id',
    'account',
    'card[\\s_-]*(?:number|no|details|credentials?)',
    '\\biban\\b',
    '\\bifsc\\b',
    'sort[\\s_-]*code',
    'routing',
    '\\bupi\\b',
    'balance',
    'credit[\\s_-]*score',
    '\\bcc[\\s_-]*(?:number|name|exp|csc|cvv)\\b',
    'credential',
    'secret',
    'token',
    'e[\\s_-]*mail',
    'phone',
    'mobile',
    'date[\\s_-]*of[\\s_-]*birth',
    '\\bdob\\b',
    'authenticat\\w*',
    '\\blogin\\b',
    '\\blogs?[\\s_-]*in\\b',
    'sign[\\s_-]*in',
    '\\busername\\b',
    'verify[\\s_-]*identity',
    'financial[\\s_-]*authori[sz]\\w*',
    '\\bauthori[sz](?:e|ation|ed)?\\b',
    '\\bmandate\\b',
    'legal[\\s_-]*consent',
    '\\bconsent\\b',
    '\\bterms?\\b',
    '\\bagree\\b',
    '\\baccept\\b',
    'signature',
    'e[\\s_-]*sign',
    'final[\\s_-]*submi\\w*',
    '\\bsubmi(?:t|ssion)\\b',
  ].join('|'),
  'i',
);
const CONSENT_REQUIRED_FIELD_PATTERN = new RegExp(
  [
    '(?:customer|full|first|last|middle|applicant|holder|user|your|primary|given|family|additional)[\\s_-]*name',
    '\\bname\\b',
    'address',
    'street',
    'locality',
    'building',
    'flat',
    'apartment',
    'house[\\s_-]*(?:number|no)',
    'landmark',
    '\\bcity\\b',
    'district',
    '\\bstate\\b',
    'country',
    'postal[\\s_-]*code',
    'pin[\\s_-]*code',
    'pincode',
    'zip[\\s_-]*code',
    '\\bincome\\b',
    'salary',
    'earnings',
    '\\bamount\\b',
    '\\bcurrency\\b',
    '\\bfrequency\\b',
    'repayment[\\s_-]*frequency',
    'pay[\\s_-]*frequency',
  ].join('|'),
  'i',
);

export interface FieldMetadata {
  readonly type: string;
  readonly role: string;
  readonly name?: string;
  readonly id?: string;
  readonly autocomplete?: string;
  readonly ariaLabel?: string;
  readonly hostLabel?: string;
  readonly placeholder?: string;
  readonly labels: readonly string[];
}

export interface HostFieldClassification {
  readonly specified: boolean;
  readonly classification?: FieldClassification;
}

export function isFormFieldElement(element: Element): boolean {
  if (FORM_CONTROL_NAMES.has(element.localName)) {
    if (element.localName === 'input') {
      const type = (element as HTMLInputElement).type.toLowerCase();
      if (NON_FIELD_INPUT_TYPES.has(type)) {
        return false;
      }
    }
    return true;
  }

  const role = element.getAttribute('role')?.trim().toLowerCase();
  return role !== undefined && FORM_CONTROL_ROLES.has(role);
}

export function readHostFieldClassification(
  element: Element,
): HostFieldClassification {
  const marked = element.closest(`[${HOST_FIELD_CLASSIFICATION_ATTRIBUTE}]`);
  if (!marked) {
    return { specified: false };
  }

  const raw = marked.getAttribute(HOST_FIELD_CLASSIFICATION_ATTRIBUTE);
  if (raw === null || raw.trim().length === 0) {
    return { specified: true };
  }

  const normalized = raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (HOST_CLASSIFICATIONS.has(normalized as FieldClassification)) {
    return {
      specified: true,
      classification: normalized as FieldClassification,
    };
  }

  return { specified: true };
}

export function classifyFieldMetadata(
  metadata: FieldMetadata,
  host: HostFieldClassification,
): FieldClassification {
  const type = metadata.type.toLowerCase();
  if (RESTRICTED_INPUT_TYPES.has(type)) {
    return 'RESTRICTED';
  }

  const normalized = [
    metadata.name,
    metadata.id,
    metadata.autocomplete,
    metadata.ariaLabel,
    metadata.hostLabel,
    metadata.placeholder,
    metadata.role,
    ...metadata.labels,
  ]
    .filter((value): value is string => value !== undefined && value !== '')
    .map((value) =>
      value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '),
    )
    .join(' ');

  if (RESTRICTED_FIELD_PATTERN.test(normalized)) {
    return 'RESTRICTED';
  }

  if (CONSENT_REQUIRED_FIELD_PATTERN.test(normalized)) {
    return host.classification === 'RESTRICTED'
      ? 'RESTRICTED'
      : 'CONSENT_REQUIRED';
  }

  if (!host.specified) {
    return 'RESTRICTED';
  }

  return host.classification ?? 'RESTRICTED';
}
