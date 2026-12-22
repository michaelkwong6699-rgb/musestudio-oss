import { z } from 'zod';

/** Yes/no query parameter. z.coerce.boolean() would read "0" and "false" as true. */
export const flag = z.enum(['1', 'true', '0', 'false']).transform((v) => v === '1' || v === 'true');
