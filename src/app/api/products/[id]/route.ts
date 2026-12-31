import { appRead } from "@/lib/http";
import { findProduct } from "@/lib/products";

export const GET = appRead(({ id }) => findProduct(id));
