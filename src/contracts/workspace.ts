import { z } from "zod";
import { simulationSchema } from "../data/simulation";
import { isDate, verdicts } from "../domain/types";

export const slotSchema = z.coerce.number().int().min(0).max(19);
export const reviewSchema = z.strictObject({
  requestRef: z.string().uuid(),
  simulation: simulationSchema,
  verdict: z.enum(verdicts),
  policyVersion: z.string(),
});
export const workspaceSchema = z.array(z.strictObject({
  slot: slotSchema,
  simulation: simulationSchema,
  reviews: z.array(reviewSchema),
}));



export const expiryEditSchema = z.strictObject({
  reference: z.string(),
  expiresOn: z.string().refine(isDate),
});
export const expiryEditsSchema = z.array(expiryEditSchema);
