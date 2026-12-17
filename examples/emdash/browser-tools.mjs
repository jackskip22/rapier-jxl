import {variants} from 'jpegxl/max';

export function browserTools(effort) {
  return {
    variants: (source, options) => variants(source, {...options, effort})
  };
}
