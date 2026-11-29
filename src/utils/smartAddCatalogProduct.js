import { getProductImageUrl } from "./productDisplayUtils";

// A catalog row in the shape the Smart Add catalog and inventory pickers use.
export function mapCatalogProduct(row = {}) {
  return {
    id: row.id,
    name: row.name || row.product_name || row.card_name || "",
    itemType: row.product_type || row.productType || "",
    expansion: row.set_name || row.expansion || "",
    setCode: row.set_code || row.setCode || "",
    productLine: row.product_line || row.productLine || "",
    packCount: row.pack_count || row.packCount || "",
    marketPrice: row.market_price ?? row.marketPrice ?? "",
    msrpPrice: row.msrp_price ?? row.msrpPrice ?? "",
    imageUrl: getProductImageUrl(row),
    upcs: [row.barcode || row.upc || ""].filter(Boolean),
    rawCatalogProduct: row,
  };
}
