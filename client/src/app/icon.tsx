import { iconImage } from '@/lib/brandImage';

export const size = { width: 512, height: 512 };
export const contentType = 'image/png';

export default function Icon() {
  return iconImage(512);
}
