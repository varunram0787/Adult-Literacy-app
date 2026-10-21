import { z } from 'zod'

export const learnerFormSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  age: z.coerce.number().min(12, 'Age must be at least 12').max(105, 'Please enter a valid age'),
  gender: z.enum(['female', 'male', 'other']),
  village: z.string().min(2, 'Village name is required'),
  phone: z.string().optional().refine(val => !val || /^[0-9+\-\s()]{7,15}$/.test(val), {
    message: 'Invalid phone number format'
  }),
  language: z.enum(['en', 'kn', 'hi']),
  baselineLevel: z.coerce.number().min(0).max(4),
  batchId: z.string().min(1, 'Please select an assigned batch')
})

export type LearnerFormData = z.infer<typeof learnerFormSchema>
