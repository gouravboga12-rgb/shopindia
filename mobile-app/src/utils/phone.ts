import { Alert, Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';

/**
 * Sanitizes a raw phone string into a dialer-ready phone number.
 */
export function normalizePhone(raw?: string | null): string {
  if (!raw) return '';
  const str = String(raw).trim();
  const hasPlus = str.startsWith('+');
  const digits = str.replace(/\D/g, '');
  if (!digits) return '';
  if (hasPlus) return `+${digits}`;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return digits;
}

/**
 * Validates that a phone string contains at least 10 digits.
 */
export function isValidPhone(raw?: string | null): boolean {
  if (!raw) return false;
  const digits = String(raw).replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

/**
 * Opens the native phone dialer with the sanitized phone number,
 * with a clean Copy Number fallback if the device cannot open tel: URLs.
 */
export async function callPhoneNumber(rawPhone?: string | null, label?: string): Promise<void> {
  const dialable = normalizePhone(rawPhone);
  if (!dialable) {
    Alert.alert('Phone Unavailable', `No phone number is available${label ? ` for ${label}` : ''}.`);
    return;
  }

  const telUrl = `tel:${dialable}`;
  try {
    await Linking.openURL(telUrl);
  } catch {
    Alert.alert(
      'Unable to Open Dialer',
      `${label ? `${label}: ` : ''}${dialable}`,
      [
        {
          text: 'Copy Number',
          onPress: () => {
            Clipboard.setStringAsync(dialable).catch(() => {});
          },
        },
        { text: 'OK' },
      ]
    );
  }
}
