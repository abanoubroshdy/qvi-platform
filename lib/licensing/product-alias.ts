import { isProductCode, PRODUCT_CODES, type ProductCode } from "@/lib/licensing/products";

/** Maps public update/download product aliases to desktop product codes. */
export function resolveUpdateProductParam(product: string): ProductCode | null {
  const trimmed = product.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === "neyora" || lower === "neyora_pro") return PRODUCT_CODES.neyoraPro;
  if (lower === "qv1" || lower === "qv1_pro") return PRODUCT_CODES.qv1Pro;
  if (lower === "qv1_eval" || lower === "qv1-eval") return PRODUCT_CODES.qv1Eval;
  if (isProductCode(trimmed)) return trimmed;
  return null;
}