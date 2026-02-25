import { z } from 'zod';

export const AnalysisSchema = z.object({
  risk_score: z.number().min(0).max(100),
  summary: z.string().min(1),
  missing_sections: z.array(z.string()).default([]),
  issues: z.array(
    z.object({
      type: z.enum([
        'Payment',
        'Scope',
        'Timeline',
        'Legal',
        'Ambiguity',
        'Other',
      ]),
      severity: z.number().min(1).max(10),
      quote: z.string().min(1),
      explanation: z.string().min(1),
      fix: z.string().min(1),
    }),
  ),
});
