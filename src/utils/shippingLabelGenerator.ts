export interface ShippingLabelData {
  orderNumber: string;
  createdAt: string;
  paymentMethod: string;
  paymentStatus: string;
  total: number;
  awbCode?: string | null;
  courierName?: string | null;
  parcelWeightGrams?: number | null;
  parcelDimensions?: string | null;
  labelUrl?: string | null;
  vendor: {
    businessName: string;
    street?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    phone?: string | null;
    gstNumber?: string | null;
  };
  customer: {
    name: string;
    phone?: string | null;
    line1?: string | null;
    line2?: string | null;
    landmark?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
  };
  items: Array<{
    name: string;
    variantName?: string | null;
    quantity: number;
  }>;
}

const esc = (v?: string | number | null) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Opens a compact 4x6-inch (100mm x 150mm) ShopIndia Shipping Label
 * occupying only the top-left ~1/4th of a standard A4 sheet (with dashed cut border).
 */
export function printShopIndiaShippingLabel(label: ShippingLabelData) {
  const isCod = String(label.paymentMethod || '').toLowerCase() === 'cod';
  const weightKg = label.parcelWeightGrams ? (label.parcelWeightGrams / 1000).toFixed(2) : '0.50';
  const custAddr = [label.customer.line1, label.customer.line2, label.customer.landmark]
    .filter(Boolean)
    .join(', ');
  const custCityPin = [label.customer.city, label.customer.state].filter(Boolean).join(', ');
  const vendCityPin = [label.vendor.city, label.vendor.state].filter(Boolean).join(', ');

  const itemRows = (label.items || [])
    .map(
      (it) => `
      <tr>
        <td style="padding:3px 4px;border-bottom:1px solid #e5e7eb;font-size:10px;font-weight:600;color:#111827;">
          ${esc(it.name)}${it.variantName && !it.name.includes(it.variantName) ? ` (${esc(it.variantName)})` : ''}
        </td>
        <td style="padding:3px 4px;border-bottom:1px solid #e5e7eb;font-size:10px;font-weight:800;text-align:right;color:#111827;">
          × ${it.quantity}
        </td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Shipping Label - ${esc(label.orderNumber)}</title>
  <style>
    @page { size: A4; margin: 10mm; }
    * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
    body { margin: 0; padding: 0; background: #fff; }
    .label-sheet {
      width: 100mm;
      min-height: 148mm;
      border: 1.5px dashed #64748b;
      padding: 4mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    @media print {
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:8px;display:flex;gap:8px;align-items:center;">
    <button onclick="window.print()" style="padding:8px 14px;background:#0F2C59;color:#fff;border:none;border-radius:8px;font-weight:700;cursor:pointer;font-size:12px;">
      Print Label (4×6" on A4)
    </button>
    ${label.labelUrl ? `<a href="${esc(label.labelUrl)}" target="_blank" rel="noopener" style="padding:8px 14px;background:#059669;color:#fff;border-radius:8px;font-weight:700;text-decoration:none;font-size:12px;">Download Shiprocket PDF</a>` : ''}
    <span style="font-size:11px;color:#64748b;">Occupies 100×150mm (1/4 A4) — cut along dashed border</span>
  </div>

  <div class="label-sheet">
    <div>
      <!-- Header -->
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #111827;padding-bottom:6px;margin-bottom:6px;">
        <div>
          <div style="font-size:16px;font-weight:900;color:#0F2C59;letter-spacing:-0.3px;">ShopIndia</div>
          <div style="font-size:9px;font-weight:700;color:#475569;text-transform:uppercase;">${esc(label.courierName || 'Standard Courier')}</div>
        </div>
        <div style="text-align:right;">
          <div style="display:inline-block;padding:3px 8px;border-radius:4px;font-size:11px;font-weight:900;background:${isCod ? '#FEF3C7' : '#D1FAE5'};color:${isCod ? '#92400E' : '#065F46'};border:1px solid ${isCod ? '#F59E0B' : '#10B981'};">
            ${isCod ? `COD: ₹${Number(label.total || 0).toLocaleString('en-IN')}` : 'PREPAID'}
          </div>
          <div style="font-size:9px;color:#475569;margin-top:2px;">Wt: ${esc(weightKg)} kg ${label.parcelDimensions ? `• ${esc(label.parcelDimensions)}` : ''}</div>
        </div>
      </div>

      <!-- Deliver To -->
      <div style="border:1.5px solid #111827;border-radius:6px;padding:6px 8px;margin-bottom:6px;background:#F8FAFC;">
        <div style="font-size:8.5px;font-weight:900;letter-spacing:0.6px;color:#475569;text-transform:uppercase;margin-bottom:2px;">SHIP TO (CUSTOMER)</div>
        <div style="font-size:13px;font-weight:900;color:#111827;">${esc(label.customer.name)}</div>
        <div style="font-size:10.5px;color:#1e293b;line-height:1.35;margin-top:2px;">${esc(custAddr)}</div>
        <div style="font-size:11px;font-weight:700;color:#111827;margin-top:2px;">
          ${esc(custCityPin)} — <span style="font-size:13px;font-weight:900;background:#111827;color:#fff;padding:1px 5px;border-radius:3px;">PIN: ${esc(label.customer.pincode || 'N/A')}</span>
        </div>
        ${label.customer.phone ? `<div style="font-size:10px;font-weight:700;color:#334155;margin-top:3px;">Ph: ${esc(label.customer.phone)}</div>` : ''}
      </div>

      <!-- Order & AWB -->
      <div style="display:flex;justify-content:space-between;align-items:center;border:1px solid #cbd5e1;border-radius:5px;padding:5px 8px;margin-bottom:6px;">
        <div>
          <div style="font-size:8.5px;color:#64748b;font-weight:700;">ORDER #</div>
          <div style="font-size:11px;font-weight:900;font-family:monospace;">${esc(label.orderNumber)}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:8.5px;color:#64748b;font-weight:700;">AWB TRACKING</div>
          <div style="font-size:11px;font-weight:900;font-family:monospace;">${esc(label.awbCode || 'ASSIGNING...')}</div>
        </div>
      </div>

      <!-- Items -->
      <table style="width:100%;border-collapse:collapse;margin-bottom:6px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="text-align:left;padding:3px 4px;font-size:9px;color:#475569;">ITEM / VARIANT</th>
            <th style="text-align:right;padding:3px 4px;font-size:9px;color:#475569;">QTY</th>
          </tr>
        </thead>
        <tbody>${itemRows}</tbody>
      </table>
    </div>

    <!-- Return / Pickup Address (Live Vendor Address) -->
    <div style="border-top:1.5px solid #111827;padding-top:5px;margin-top:4px;">
      <div style="font-size:8px;font-weight:900;letter-spacing:0.5px;color:#475569;text-transform:uppercase;">PICKUP / RETURN TO (VENDOR):</div>
      <div style="font-size:10px;font-weight:800;color:#111827;">${esc(label.vendor.businessName)}</div>
      <div style="font-size:9.5px;color:#334155;line-height:1.3;">
        ${esc(label.vendor.street || '')}${label.vendor.street ? ', ' : ''}${esc(vendCityPin)}${label.vendor.pincode ? ` - ${esc(label.vendor.pincode)}` : ''}
      </div>
      <div style="font-size:9px;color:#475569;margin-top:1px;">
        ${label.vendor.phone ? `Ph: ${esc(label.vendor.phone)}` : ''}${label.vendor.gstNumber ? ` • GST: ${esc(label.vendor.gstNumber)}` : ''}
      </div>
    </div>
  </div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=520,height=720');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
}
