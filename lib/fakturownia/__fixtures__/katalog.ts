// Nagrane kształty odpowiedzi Fakturowni (dane fikcyjne, pola jak w API): lista towarów, lista magazynu, cennik.
export const TOWARY = [
  { id: 101, code: 'BOMBKA-1', ean_code: '5900000000011', name: 'Bombka czerwona', service: false },
  { id: 102, code: 'bombka-2', ean_code: null, name: 'Bombka złota', service: false },
  { id: 103, code: 'DUBEL', name: 'Dubel A' },
  { id: 104, code: 'dubel ', name: 'Dubel B' },
  { id: 105, code: 'SZYSZKI-KG', name: 'Szyszki na wagę', quantity_unit: 'kg' },
  { id: 106, code: 'DOSTAWA', name: 'Dostawa', service: true },
]

/** `products.json?warehouse_id=30115`: lista pomija zerowe stany (BOMBKA-2 nieobecna = 0). */
export const MAGAZYN = [
  { id: 101, code: 'BOMBKA-1', warehouse_quantity: '7.0' },
  { id: 105, code: 'SZYSZKI-KG', warehouse_quantity: '2.5' },
]

export const CENNIK = {
  id: 5407,
  name: 'Detal brutto',
  currency: 'PLN',
  price_list_positions: [
    { priceable_id: 101, priceable_type: 'Product', price_gross: '12.99', price_net: '10.56' },
    { priceable_id: 102, priceable_type: 'Product', price_gross: '15.00' },
    { priceable_id: 102, priceable_type: 'Product', price_gross: '16.00' },
    { priceable_id: 105, priceable_type: 'Product', price_gross: '30' },
    { priceable_id: 999, priceable_type: 'Category', price_gross: '1' },
  ],
}
