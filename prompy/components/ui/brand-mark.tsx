import Image from "next/image";
import { BRAND } from "@/lib/brand";

/** Decorative beside the wordmark; the enclosing link supplies its name. */
export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <Image src={BRAND.logo} alt="" width={96} height={96} />
    </span>
  );
}
