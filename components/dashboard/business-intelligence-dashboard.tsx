"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatCurrency, formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import {
  ArrowLeft,
  ArrowUp,
  BarChart3,
  CalendarDays,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Filter,
  LoaderCircle,
  RefreshCw,
  Search,
  Truck,
  X,
} from "lucide-react";

type Client = ReturnType<typeof createClient>;
type DateRange = { startDate: string; endDate: string };
type StatusBreakdown = { status: string; count: number; order_value?: number };
type DailyValue = { date: string; order_count: number; order_value: number };
type DailySale = { date: string; transaction_count: number; sales_value: number };
type CategorySale = {
  category_id: string;
  category_name: string;
  quantity_sold: number;
  transaction_count: number;
  sales_value: number;
};
type ReportingSummary = {
  period: { start_date: string; end_date: string };
  orders: {
    total_count: number;
    non_cancelled_count: number;
    cancelled_count: number;
    order_value: number;
    all_status_order_value: number;
    average_order_value: number;
    delivered_count: number;
    delivered_order_value: number;
    status_breakdown: StatusBreakdown[];
  };
  daily_order_values: DailyValue[];
  daily_delivered_sales: DailySale[];
  category_sales: CategorySale[];
};
type DeliveryPerformanceSummary = {
  total_count: number;
  unassigned_count: number;
  overdue_active_count: number;
  scheduled_count: number;
  delivered_count: number;
  failed_count: number;
  delivered_with_schedule_count: number;
  on_time_delivered_count: number;
  late_delivered_count: number;
  on_time_rate: number;
  average_hours_to_completion: number | null;
  status_breakdown: Array<{ status: string; count: number }>;
};
type Props = {
  supabase: Client;
  range: DateRange;
  onRangeChange: (range: DateRange) => void;
  report: ReportingSummary | null;
  previousReport: ReportingSummary | null;
  deliveryPerformance: DeliveryPerformanceSummary | null;
  previousDeliveryPerformance: DeliveryPerformanceSummary | null;
  loading: boolean;
  onRefresh: (options?: { silent?: boolean }) => Promise<boolean>;
};
type Metric = "sales" | "orderValue" | "deliveries" | "statuses";
type Breadcrumb = { type: string; id: string; label: string };

type BIOrder = {
  order_id: string;
  order_no: number;
  customer_id: string;
  order_date: string;
  total_amount: number;
  order_status: string;
};
type BIOrderDetail = {
  order_detail_id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
  subtotal: number | null;
};
type BIProduct = { product_id: string; product_name: string; category_id: string | null };
type BICategory = { category_id: string; category_name: string };
type BICustomer = { customer_id: string; customer_name: string; contact_number: string | null };
type BIDelivery = {
  delivery_id: string;
  order_id: string;
  delivery_address: string;
  delivery_date: string | null;
  tracking_number: string;
  delivery_status: string;
};
type SalesLine = {
  line: BIOrderDetail;
  order: BIOrder;
  product: BIProduct | undefined;
  categoryId: string;
  categoryName: string;
  customer: BICustomer | undefined;
};
type OrderBundle = {
  order: BIOrder;
  customer: BICustomer | undefined;
  delivery: BIDelivery | null;
  lines: Array<BIOrderDetail & { product: BIProduct | undefined }>;
};
type DrawerData = {
  sales: SalesLine[];
  orders: OrderBundle[];
  deliveries: OrderBundle[];
};
type ViewRow = {
  id: string;
  title: string;
  subtitle: string;
  date?: string;
  status?: string;
  filterValue?: string;
  amount?: number;
  count?: number;
  searchText: string;
  onClick: () => void;
};
type RangePreset =
  | "today"
  | "yesterday"
  | "thisWeek"
  | "lastWeek"
  | "last30Days"
  | "thisMonth"
  | "lastMonth"
  | "thisYear"
  | "custom";

const PAGE_SIZE = 10;
const PAGE_CHUNK = 200;

function dateShift(value: string, offset: number): string {
  const date = new Date(value + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function daysInclusive(range: DateRange): number {
  return Math.max(
    1,
    Math.round(
      (Date.parse(range.endDate + "T00:00:00Z") -
        Date.parse(range.startDate + "T00:00:00Z")) /
        86400000,
    ) + 1,
  );
}

function getPresetRange(preset: Exclude<RangePreset, "custom">): DateRange {
  const todayParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => todayParts.find((item) => item.type === type)?.value ?? "0";
  const today = part("year") + "-" + part("month") + "-" + part("day");
  const weekday = new Date(today + "T00:00:00Z").getUTCDay();
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday;

  switch (preset) {
    case "today":
      return { startDate: today, endDate: today };
    case "yesterday": {
      const yesterday = dateShift(today, -1);
      return { startDate: yesterday, endDate: yesterday };
    }
    case "thisWeek":
      return { startDate: dateShift(today, mondayOffset), endDate: today };
    case "lastWeek": {
      const endDate = dateShift(today, mondayOffset - 1);
      return { startDate: dateShift(endDate, -6), endDate };
    }
    case "last30Days":
      return { startDate: dateShift(today, -29), endDate: today };
    case "thisMonth":
      return { startDate: today.slice(0, 7) + "-01", endDate: today };
    case "lastMonth": {
      const thisMonthStart = today.slice(0, 7) + "-01";
      const endDate = dateShift(thisMonthStart, -1);
      return { startDate: endDate.slice(0, 7) + "-01", endDate };
    }
    case "thisYear":
      return { startDate: today.slice(0, 4) + "-01-01", endDate: today };
  }
}

function manilaStart(value: string): string {
  return new Date(value + "T00:00:00+08:00").toISOString();
}

function manilaEndExclusive(value: string): string {
  return new Date(dateShift(value, 1) + "T00:00:00+08:00").toISOString();
}

type TrendGrouping = "day" | "week" | "month";
type TrendPoint = {
  label: string;
  startDate: string;
  endDate: string;
  value: number;
  count: number;
};

function groupDailyTrend(
  points: Array<{ date: string; value: number; count: number }>,
  range: DateRange,
  grouping: TrendGrouping,
): TrendPoint[] {
  const grouped = new Map<string, TrendPoint>();

  for (const point of points) {
    let startDate = point.date;
    let endDate = point.date;
    let label = point.date.slice(5);

    if (grouping === "week") {
      const weekday = new Date(point.date + "T12:00:00Z").getUTCDay();
      const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
      startDate = dateShift(point.date, mondayOffset);
      endDate = dateShift(startDate, 6);
      label = "Week of " + startDate.slice(5);
    } else if (grouping === "month") {
      startDate = point.date.slice(0, 7) + "-01";
      const dateParts = startDate.split("-").map(Number);
      endDate = new Date(Date.UTC(dateParts[0], dateParts[1], 0)).toISOString().slice(0, 10);
      label = new Intl.DateTimeFormat("en-PH", {
        month: "short",
        year: "2-digit",
        timeZone: "UTC",
      }).format(new Date(startDate + "T12:00:00Z"));
    }

    const clippedStart = startDate < range.startDate ? range.startDate : startDate;
    const clippedEnd = endDate > range.endDate ? range.endDate : endDate;
    const existing = grouped.get(startDate);
    if (existing) {
      existing.value += point.value;
      existing.count += point.count;
    } else {
      grouped.set(startDate, {
        label,
        startDate: clippedStart,
        endDate: clippedEnd,
        value: point.value,
        count: point.count,
      });
    }
  }

  return Array.from(grouped.values()).sort((a, b) => a.startDate.localeCompare(b.startDate));
}

type PageResult<T> = { data: T[] | null; error: { message: string } | null };

async function fetchAllPages<T>(
  fetchPage: (start: number, end: number) => Promise<PageResult<T>>,
): Promise<T[]> {
  const result: T[] = [];
  for (let offset = 0; offset < 20000; offset += PAGE_CHUNK) {
    const page = await fetchPage(offset, offset + PAGE_CHUNK - 1);
    if (page.error) throw new Error(page.error.message);
    const rows = page.data ?? [];
    result.push(...rows);
    if (rows.length < PAGE_CHUNK) return result;
  }
  throw new Error("The selected period contains more than 20,000 records. Narrow the date range and try again.");
}

async function loadOrders(
  supabase: Client,
  range: DateRange,
  status?: string,
): Promise<BIOrder[]> {
  return fetchAllPages<BIOrder>(async (start, end) => {
    let query = supabase
      .from("customer_orders")
      .select("order_id,order_no,customer_id,order_date,total_amount,order_status")
      .gte("order_date", manilaStart(range.startDate))
      .lt("order_date", manilaEndExclusive(range.endDate))
      .order("order_date", { ascending: false })
      .range(start, end);
    if (status) query = query.eq("order_status", status);
    const { data, error } = await query;
    return { data: data as BIOrder[] | null, error: error ? { message: error.message } : null };
  });
}

async function loadOrderBundle(
  supabase: Client,
  range: DateRange,
  status?: string,
): Promise<{ bundles: OrderBundle[]; categories: BICategory[]; products: BIProduct[] }> {
  const orders = await loadOrders(supabase, range, status);
  const ids = orders.map((order) => order.order_id);
  if (!ids.length) return { bundles: [], categories: [], products: [] };

  const detailRows: BIOrderDetail[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const result = await fetchAllPages<BIOrderDetail>(async (start, end) => {
      const response = await supabase
        .from("order_details")
        .select("order_detail_id,order_id,product_id,quantity,unit_price,subtotal")
        .in("order_id", ids.slice(i, i + 100))
        .range(start, end);
      return {
        data: response.data as BIOrderDetail[] | null,
        error: response.error ? { message: response.error.message } : null,
      };
    });
    detailRows.push(...result);
  }

  const productIds = Array.from(new Set(detailRows.map((line) => line.product_id)));
  const customerIds = Array.from(new Set(orders.map((order) => order.customer_id)));
  const [productResults, customerResults, categories] = await Promise.all([
    productIds.length
      ? supabase.from("products").select("product_id,product_name,category_id").in("product_id", productIds)
      : Promise.resolve({ data: [], error: null }),
    customerIds.length
      ? supabase.from("customers").select("customer_id,customer_name,contact_number").in("customer_id", customerIds)
      : Promise.resolve({ data: [], error: null }),
    supabase.from("product_categories").select("category_id,category_name").order("category_name"),
  ]);

  const fetchError = productResults.error ?? customerResults.error ?? categories.error;
  if (fetchError) throw new Error(fetchError.message);

  const deliveryRows: BIDelivery[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const deliveryResult = await supabase
      .from("deliveries")
      .select("delivery_id,order_id,delivery_address,delivery_date,tracking_number,delivery_status")
      .in("order_id", ids.slice(i, i + 100));
    if (deliveryResult.error) throw new Error(deliveryResult.error.message);
    deliveryRows.push(...((deliveryResult.data ?? []) as BIDelivery[]));
  }

  const productMap = new Map(
    ((productResults.data ?? []) as BIProduct[]).map((product) => [product.product_id, product]),
  );
  const customerMap = new Map(
    ((customerResults.data ?? []) as BICustomer[]).map((customer) => [customer.customer_id, customer]),
  );
  const categoryRows = (categories.data ?? []) as BICategory[];
  const detailMap = new Map<string, BIOrderDetail[]>();
  for (const line of detailRows) {
    const current = detailMap.get(line.order_id) ?? [];
    current.push(line);
    detailMap.set(line.order_id, current);
  }
  const deliveryMap = new Map(deliveryRows.map((delivery) => [delivery.order_id, delivery]));

  const bundles = orders.map((order) => ({
    order,
    customer: customerMap.get(order.customer_id),
    delivery: deliveryMap.get(order.order_id) ?? null,
    lines: (detailMap.get(order.order_id) ?? []).map((line) => ({
      ...line,
      product: productMap.get(line.product_id),
    })),
  }));

  return { bundles, categories: categoryRows, products: Array.from(productMap.values()) };
}

async function loadSalesLines(
  supabase: Client,
  range: DateRange,
): Promise<{ lines: SalesLine[]; bundles: OrderBundle[] }> {
  const result = await loadOrderBundle(supabase, range, "delivered");
  const categoryMap = new Map(result.categories.map((item) => [item.category_id, item.category_name]));
  const lines: SalesLine[] = [];
  for (const bundle of result.bundles) {
    for (const line of bundle.lines) {
      const categoryId = line.product?.category_id ?? "uncategorized";
      lines.push({
        line,
        order: bundle.order,
        product: line.product,
        categoryId,
        categoryName: line.product?.category_id
          ? categoryMap.get(line.product.category_id) ?? "Uncategorized"
          : "Uncategorized",
        customer: bundle.customer,
      });
    }
  }
  return { lines, bundles: result.bundles };
}

function statusLabel(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function percentageChange(current: number, previous: number): string {
  if (previous === 0) return current > 0 ? "New activity" : "No change";
  const percent = ((current - previous) / Math.abs(previous)) * 100;
  const sign = percent > 0 ? "+" : "";
  return sign + percent.toFixed(1) + "% vs previous period";
}

function xmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

function createStoredZip(files: Array<{ name: string; contents: string }>): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.contents);
    const checksum = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x0021, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x0021, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralDirectory = concatBytes(centralParts);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralDirectory.length, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const zipBytes = concatBytes([...localParts, centralDirectory, end]);
  const zipBuffer = new ArrayBuffer(zipBytes.length);
  new Uint8Array(zipBuffer).set(zipBytes);
  return new Blob([zipBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

function exportXlsx(title: string, range: DateRange, rows: Array<Record<string, string | number | null>>): boolean {
  if (!rows.length) return false;
  const headers = Object.keys(rows[0]);
  const columnName = (index: number): string => {
    let value = index + 1;
    let label = "";
    while (value > 0) {
      const remainder = (value - 1) % 26;
      label = String.fromCharCode(65 + remainder) + label;
      value = Math.floor((value - 1) / 26);
    }
    return label;
  };
  const amountHeader = headers.find((header) => /amount|sales|collected|total/i.test(header));
  const amountTotal = amountHeader
    ? rows.reduce((sum, row) => sum + (typeof row[amountHeader] === "number" ? Number(row[amountHeader]) : 0), 0)
    : null;
  const generatedAt = new Date().toLocaleString("en-PH", { timeZone: "Asia/Manila" });
  const totalsRow = headers.map((header, index) =>
    index === 0 ? "TOTAL" : header === amountHeader ? amountTotal : null
  );
  const matrix: Array<Array<string | number | null>> = [
    ["Hawaiian-Philippine Company"],
    [title],
    ["Reporting period", range.startDate + " to " + range.endDate],
    ["Generated", generatedAt],
    [],
    headers,
    ...rows.map((row) => headers.map((key) => row[key])),
    totalsRow,
  ];
  const sheetRows = matrix.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const ref = columnName(columnIndex) + (rowIndex + 1);
      if (typeof value === "number" && Number.isFinite(value)) {
        return '<c r="' + ref + '"><v>' + String(value) + '</v></c>';
      }
      const text = value === null || value === undefined ? "" : String(value);
      return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(text) + "</t></is></c>";
    }).join("");
    return '<row r="' + (rowIndex + 1) + '">' + cells + "</row>";
  }).join("");
  const fileTitle = xmlEscape(title);
  const files = [
    {
      name: "[Content_Types].xml",
      contents: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        "</Types>",
    },
    {
      name: "_rels/.rels",
      contents: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        "</Relationships>",
    },
    {
      name: "xl/workbook.xml",
      contents: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        "<sheets><sheet name=\"" + fileTitle.slice(0, 31) + '\" sheetId="1" r:id="rId1"/></sheets></workbook>',
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      contents: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        "</Relationships>",
    },
    {
      name: "xl/worksheets/sheet1.xml",
      contents: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        sheetRows + "</sheetData></worksheet>",
    },
  ];
  const blob = createStoredZip(files);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = title.toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".xlsx";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}

function exportPdf(title: string, range: DateRange, rows: Array<Record<string, string | number | null>>): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  const headers = rows.length ? Object.keys(rows[0]) : [];
  const headerHtml = headers.map((header) => "<th>" + xmlEscape(header) + "</th>").join("");
  const amountHeader = headers.find((header) => /amount|sales|collected|total/i.test(header));
  const amountTotal = amountHeader
    ? rows.reduce((sum, row) => sum + (typeof row[amountHeader] === "number" ? Number(row[amountHeader]) : 0), 0)
    : null;
  const bodyHtml = rows.map((row) => {
    return "<tr>" + headers.map((header) => {
      const value = row[header] === null || row[header] === undefined ? "" : String(row[header]);
      return "<td>" + xmlEscape(value) + "</td>";
    }).join("") + "</tr>";
  }).join("");
  win.document.write(
    "<!doctype html><html><head><title>" + xmlEscape(title) + "</title>" +
    "<style>body{font:12px Arial,sans-serif;color:#29221c;padding:28px}h1{font-size:20px;margin:0 0 6px}p{color:#705f4c;margin:0 0 18px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d8c9b8;padding:7px;text-align:left;vertical-align:top}th{background:#f4eadc}tr{page-break-inside:avoid}@media print{body{padding:0}}</style>" +
    "</head><body><h1>Hawaiian-Philippine Company</h1><h2>" + xmlEscape(title) +
    "</h2><p>Reporting period: " + range.startDate + " to " + range.endDate +
    " · Generated: " + new Date().toLocaleString("en-PH", { timeZone: "Asia/Manila" }) +
    "</p>" + (amountTotal === null ? "" : "<p><strong>Filtered total:</strong> " + amountTotal.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "</p>") +
    "<table><thead><tr>" + headerHtml + "</tr></thead><tbody>" + bodyHtml +
    "</tbody></table><script>window.onload=function(){window.print()}</script></body></html>",
  );
  win.document.close();
  return true;
}

export function BusinessIntelligenceDashboard({
  supabase,
  range,
  onRangeChange,
  report,
  previousReport,
  deliveryPerformance,
  previousDeliveryPerformance,
  loading,
  onRefresh,
}: Props) {
  const [drawerMetric, setDrawerMetric] = useState<Metric | null>(null);
  const [drawerPath, setDrawerPath] = useState<Breadcrumb[]>([]);
  const [drawerData, setDrawerData] = useState<DrawerData>({
    sales: [],
    orders: [],
    deliveries: [],
  });
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [drawerRange, setDrawerRange] = useState<DateRange>(range);
  const [search, setSearch] = useState("");
  const [filterValue, setFilterValue] = useState("all");
  const [sortBy, setSortBy] = useState("date_desc");
  const [page, setPage] = useState(0);
  const [preset, setPreset] = useState<RangePreset>("last30Days");
  const [trendGrouping, setTrendGrouping] = useState<TrendGrouping>("day");
  const [toast, setToast] = useState<{ message: string; tone: "success" | "warning" | "error" } | null>(null);
  const [liveStatus, setLiveStatus] = useState<"connecting" | "live" | "fallback">("connecting");
  const [backgroundRefreshing, setBackgroundRefreshing] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((message: string, tone: "success" | "warning" | "error" = "success") => {
    setToast({ message, tone });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3600);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    let subscribed = false;
    let disposed = false;
    let refreshInFlight = false;
    let refreshQueued = false;

    const runBackgroundRefresh = async () => {
      if (disposed) return;
      if (refreshInFlight) {
        refreshQueued = true;
        return;
      }

      refreshInFlight = true;
      setBackgroundRefreshing(true);
      try {
        const succeeded = await onRefresh({ silent: true });
        if (!succeeded && !disposed) {
          notify("Dashboard refresh failed. Showing the last successfully loaded data.", "error");
        }
      } catch {
        if (!disposed) {
          notify("Dashboard refresh failed. Showing the last successfully loaded data.", "error");
        }
      } finally {
        refreshInFlight = false;
        if (!disposed) {
          setBackgroundRefreshing(false);
          if (refreshQueued) {
            refreshQueued = false;
            scheduleRefresh();
          }
        }
      }
    };

    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      // Batch related order and line-item events from one operation.
      refreshTimer = setTimeout(() => {
        void runBackgroundRefresh();
      }, 700);
    };

    const channel = supabase
      .channel("admin-bi-live-dashboard")
      .on("postgres_changes", { event: "*", schema: "public", table: "customer_orders" }, scheduleRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "order_details" }, scheduleRefresh)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          subscribed = true;
          setLiveStatus("live");
          if (fallbackTimer) {
            clearInterval(fallbackTimer);
            fallbackTimer = null;
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          subscribed = false;
          setLiveStatus("fallback");
          if (!fallbackTimer) {
            fallbackTimer = setInterval(() => {
              if (!subscribed) scheduleRefresh();
            }, 60000);
          }
        }
      });

    return () => {
      disposed = true;
      if (refreshTimer) clearTimeout(refreshTimer);
      if (fallbackTimer) clearInterval(fallbackTimer);
      void supabase.removeChannel(channel);
    };
  }, [supabase, onRefresh, notify]);

  useEffect(() => {
    if (!drawerMetric) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;
      if (event.key === "Escape") {
        event.preventDefault();
        setDrawerMetric(null);
      } else if (event.altKey && event.key === "ArrowLeft") {
        event.preventDefault();
        setDrawerPath((current) => current.slice(0, -1));
      } else if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawerMetric]);

  useEffect(() => {
    setPage(0);
  }, [search, filterValue, sortBy, drawerPath]);

  const currentSales = Number(report?.orders.delivered_order_value ?? 0);
  const previousSales = Number(previousReport?.orders.delivered_order_value ?? 0);
  const currentOrderValue = Number(report?.orders.order_value ?? 0);
  const previousOrderValue = Number(previousReport?.orders.order_value ?? 0);
  const averageDeliveredValue =
    (report?.orders.delivered_count ?? 0) > 0
      ? currentSales / (report?.orders.delivered_count ?? 1)
      : 0;

  const applyPreset = (nextPreset: RangePreset) => {
    setPreset(nextPreset);
    if (nextPreset === "custom") return;
    onRangeChange(getPresetRange(nextPreset));
    notify("Dashboard date filter applied.");
  };

  const clearFilters = () => {
    setPreset("last30Days");
    onRangeChange(getPresetRange("last30Days"));
    setFilterValue("all");
    setSearch("");
    notify("Dashboard filters cleared.");
  };

  const fetchDrawerData = async (metric: Metric, selectedRange: DateRange): Promise<DrawerData> => {
    if (metric === "sales") {
      const result = await loadSalesLines(supabase, selectedRange);
      return { sales: result.lines, orders: result.bundles, deliveries: [] };
    }
    const result = await loadOrderBundle(supabase, selectedRange);
    const bundles = metric === "deliveries"
      ? result.bundles.filter((item) => item.delivery !== null)
      : result.bundles;
    return {
      sales: [],
      orders: metric === "deliveries" ? [] : bundles,
      deliveries: metric === "deliveries" ? bundles : [],
    };
  };

  const openDrawer = async (
    metric: Metric,
    options?: { range?: DateRange; initialPath?: Breadcrumb[] },
  ) => {
    const selectedRange = options?.range ?? range;
    setDrawerMetric(metric);
    setDrawerPath(options?.initialPath ?? []);
    setDrawerRange(selectedRange);
    setDrawerData({ sales: [], orders: [], deliveries: [] });
    setDrawerLoading(true);
    setDrawerError(null);
    setSearch("");
    setFilterValue("all");
    setPage(0);
    try {
      const data = await fetchDrawerData(metric, selectedRange);
      setDrawerData(data);
    } catch (caughtError) {
      setDrawerError(caughtError instanceof Error ? caughtError.message : "Unable to load dashboard details.");
    } finally {
      setDrawerLoading(false);
    }
  };

  const addCrumb = (crumb: Breadcrumb) => {
    setDrawerPath((current) => [...current, crumb]);
  };

  const breadcrumbTitle = drawerMetric === "sales"
    ? "Recorded sales"
    : drawerMetric === "orderValue"
      ? "Daily order value"
      : drawerMetric === "deliveries"
        ? "Delivery performance"
        : "Order status summary";

  const buildSalesRows = (): ViewRow[] => {
    const current = drawerPath;
    const sales = drawerData.sales;

    if (current.length === 0) {
      const grouped = new Map<string, SalesLine[]>();
      for (const line of sales) {
        const list = grouped.get(line.categoryId) ?? [];
        list.push(line);
        grouped.set(line.categoryId, list);
      }
      return Array.from(grouped.entries()).map(([id, lines]) => ({
        id,
        title: lines[0].categoryName,
        subtitle: lines.length + " product line(s) · " +
          lines.reduce((sum, item) => sum + item.line.quantity, 0) + " units sold",
        date: drawerRange.startDate + " – " + drawerRange.endDate,
        amount: lines.reduce((sum, item) => sum + Number(item.line.subtotal ?? item.line.unit_price * item.line.quantity), 0),
        count: new Set(lines.map((item) => item.order.order_id)).size,
        filterValue: "category",
        searchText: lines[0].categoryName + " " + id,
        onClick: () => addCrumb({ type: "category", id, label: lines[0].categoryName }),
      })).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
    }

    if (current.length === 1) {
      const categoryLines = sales.filter((item) => item.categoryId === current[0].id);
      const grouped = new Map<string, SalesLine[]>();
      for (const line of categoryLines) {
        const id = line.line.product_id;
        const list = grouped.get(id) ?? [];
        list.push(line);
        grouped.set(id, list);
      }
      return Array.from(grouped.entries()).map(([id, lines]) => ({
        id,
        title: lines[0].product?.product_name ?? "Product",
        subtitle: lines.reduce((sum, item) => sum + item.line.quantity, 0) + " units sold · " +
          lines.length + " order line(s)",
        amount: lines.reduce((sum, item) => sum + Number(item.line.subtotal ?? item.line.unit_price * item.line.quantity), 0),
        count: new Set(lines.map((item) => item.order.order_id)).size,
        filterValue: "product",
        searchText: (lines[0].product?.product_name ?? "") + " " + id,
        onClick: () => addCrumb({ type: "product", id, label: lines[0].product?.product_name ?? "Product" }),
      })).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
    }

    const productId = current[1].id;
    const matching = sales.filter((item) => item.categoryId === current[0].id && item.line.product_id === productId);
    if (current.length === 2) {
      return matching.map((item) => ({
        id: item.line.order_detail_id,
        title: "Order #" + item.order.order_no,
        subtitle: (item.customer?.customer_name ?? "Customer") + " · " +
          (item.product?.product_name ?? "Product") + " · " + item.line.quantity + " unit(s)",
        date: item.order.order_date,
        status: statusLabel(item.order.order_status),
        filterValue: item.order.order_status,
        amount: Number(item.line.subtotal ?? item.line.unit_price * item.line.quantity),
        searchText: item.order.order_no + " " + item.order.order_id + " " +
          (item.customer?.customer_name ?? "") + " " + (item.product?.product_name ?? ""),
        onClick: () => addCrumb({
          type: "salesLine",
          id: item.line.order_detail_id,
          label: "Order #" + item.order.order_no,
        }),
      }));
    }
    return [];
  };

  const buildOrderRows = (): ViewRow[] => {
    const current = drawerPath;
    const orders = drawerData.orders;
    const statusGroups = new Map<string, OrderBundle[]>();
    for (const item of orders) {
      const list = statusGroups.get(item.order.order_status) ?? [];
      list.push(item);
      statusGroups.set(item.order.order_status, list);
    }

    if (current.length === 0) {
      return Array.from(statusGroups.entries()).map(([status, bundles]) => ({
        id: status,
        title: statusLabel(status),
        subtitle: bundles.length + " order(s)",
        amount: bundles
          .filter((item) => status !== "cancelled")
          .reduce((sum, item) => sum + Number(item.order.total_amount), 0),
        count: bundles.length,
        filterValue: status,
        searchText: status,
        onClick: () => addCrumb({ type: "status", id: status, label: statusLabel(status) }),
      }));
    }

    if (current[0].type === "status" && current.length === 1 && drawerMetric === "orderValue") {
      const matching = orders.filter((item) => item.order.order_status === current[0].id);
      const customers = new Map<string, OrderBundle[]>();
      for (const item of matching) {
        const customerId = item.order.customer_id;
        const list = customers.get(customerId) ?? [];
        list.push(item);
        customers.set(customerId, list);
      }
      return Array.from(customers.entries()).map(([id, bundles]) => ({
        id,
        title: bundles[0].customer?.customer_name ?? "Customer",
        subtitle: bundles.length + " order(s)",
        amount: bundles.reduce((sum, item) => sum + Number(item.order.total_amount), 0),
        count: bundles.length,
        filterValue: current[0].id,
        searchText: (bundles[0].customer?.customer_name ?? "") + " " + id,
        onClick: () => addCrumb({ type: "customer", id, label: bundles[0].customer?.customer_name ?? "Customer" }),
      }));
    }

    if (current.length === 1 || (current.length === 2 && current[1].type === "status")) {
      const status = current.length === 1 ? current[0].id : current[1].id;
      const matching = orders.filter((item) => item.order.order_status === status);
      return matching.map((item) => ({
        id: item.order.order_id,
        title: "Order #" + item.order.order_no,
        subtitle: item.customer?.customer_name ?? "Customer",
        date: item.order.order_date,
        status: statusLabel(item.order.order_status),
        filterValue: item.order.order_status,
        amount: Number(item.order.total_amount),
        count: item.lines.reduce((sum, line) => sum + line.quantity, 0),
        searchText: item.order.order_no + " " + item.order.order_id + " " + (item.customer?.customer_name ?? ""),
        onClick: () => addCrumb({ type: "order", id: item.order.order_id, label: "Order #" + item.order.order_no }),
      }));
    }

    if (current.length === 2 && current[1].type === "customer") {
      return orders.filter((item) => item.order.customer_id === current[1].id).map((item) => ({
        id: item.order.order_id,
        title: "Order #" + item.order.order_no,
        subtitle: item.customer?.customer_name ?? "Customer",
        date: item.order.order_date,
        status: statusLabel(item.order.order_status),
        filterValue: item.order.order_status,
        amount: Number(item.order.total_amount),
        count: item.lines.reduce((sum, line) => sum + line.quantity, 0),
        searchText: item.order.order_no + " " + item.order.order_id,
        onClick: () => addCrumb({ type: "order", id: item.order.order_id, label: "Order #" + item.order.order_no }),
      }));
    }
    return [];
  };

  const buildDeliveryRows = (): ViewRow[] => {
    const current = drawerPath;
    const deliveries = drawerData.deliveries;
    if (current.length === 0) {
      const grouped = new Map<string, OrderBundle[]>();
      for (const item of deliveries) {
        const status = item.delivery?.delivery_status ?? "unknown";
        const list = grouped.get(status) ?? [];
        list.push(item);
        grouped.set(status, list);
      }
      return Array.from(grouped.entries()).map(([status, items]) => ({
        id: status,
        title: statusLabel(status),
        subtitle: items.length + " delivery record(s)",
        count: items.length,
        filterValue: status,
        searchText: status,
        onClick: () => addCrumb({ type: "deliveryStatus", id: status, label: statusLabel(status) }),
      }));
    }
    if (current[0]?.type === "deliveryStatus") {
      return deliveries
        .filter((item) => item.delivery?.delivery_status === current[0].id)
        .map((item) => ({
          id: item.order.order_id,
          title: "Order #" + item.order.order_no,
          subtitle: (item.customer?.customer_name ?? "Customer") + " · " + (item.delivery?.tracking_number ?? "No tracking number"),
          date: item.order.order_date,
          status: statusLabel(item.delivery?.delivery_status ?? "unknown"),
          filterValue: item.delivery?.delivery_status ?? "unknown",
          amount: Number(item.order.total_amount),
          count: item.lines.reduce((sum, line) => sum + line.quantity, 0),
          searchText: item.order.order_no + " " + item.order.order_id + " " +
            (item.customer?.customer_name ?? "") + " " + (item.delivery?.tracking_number ?? ""),
          onClick: () => addCrumb({ type: "order", id: item.order.order_id, label: "Order #" + item.order.order_no }),
        }));
    }
    return [];
  };


  const selectedOrder = drawerPath.length >= 2 && drawerPath[drawerPath.length - 1].type === "order"
    ? [...drawerData.orders, ...drawerData.deliveries].find(
        (item) => item.order.order_id === drawerPath[drawerPath.length - 1].id,
      )
    : undefined;
  const orderDetail = selectedOrder;

  let viewRows: ViewRow[] = [];
  if (drawerMetric === "sales") viewRows = buildSalesRows();
  else if (drawerMetric === "deliveries") viewRows = buildDeliveryRows();
  else if (drawerMetric === "orderValue" || drawerMetric === "statuses") viewRows = buildOrderRows();

  const filterOptions = Array.from(new Set(viewRows.map((row) => row.filterValue).filter(Boolean))) as string[];
  const filteredRows = viewRows
    .filter((row) => {
      const matchesSearch = !search.trim() || row.searchText.toLowerCase().includes(search.trim().toLowerCase());
      const matchesFilter = filterValue === "all" || row.filterValue === filterValue;
      return matchesSearch && matchesFilter;
    })
    .sort((a, b) => {
      if (sortBy === "amount_desc") return Number(b.amount ?? 0) - Number(a.amount ?? 0);
      if (sortBy === "amount_asc") return Number(a.amount ?? 0) - Number(b.amount ?? 0);
      if (sortBy === "name_asc") return a.title.localeCompare(b.title);
      const dateA = a.date ? new Date(a.date).getTime() : 0;
      const dateB = b.date ? new Date(b.date).getTime() : 0;
      return dateB - dateA;
    });
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPageRows = filteredRows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const exportRecords = filteredRows.map((row) => ({
    Record: row.title,
    Details: row.subtitle,
    Date: row.date ?? "",
    Status: row.status ?? row.filterValue ?? "",
    Amount_PHP: Number(row.amount ?? 0),
    Count: Number(row.count ?? 0),
  }));

  const salesDetail = drawerPath.length === 3
    ? drawerData.sales.find((item) => item.line.order_detail_id === drawerPath[2].id)
    : undefined;

  const renderDetail = (): ReactNode => {
    if (drawerMetric === "sales" && salesDetail) {
      const line = salesDetail.line;
      return (
        <div className="rounded-xl border border-border bg-muted/60 p-4">
          <h4 className="font-semibold text-card-foreground">Delivered sales transaction</h4>
          <p className="mt-1 text-xs text-muted-foreground">{salesDetail.customer?.customer_name ?? "Customer"} · {formatDate(salesDetail.order.order_date)}</p>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            {[
              ["Transaction ID", line.order_detail_id],
              ["Order ID", salesDetail.order.order_id],
              ["Order number", "Order #" + salesDetail.order.order_no],
              ["Product", salesDetail.product?.product_name ?? "Product"],
              ["Category", salesDetail.categoryName],
              ["Quantity sold", String(line.quantity)],
              ["Unit price", formatCurrency(Number(line.unit_price))],
              ["Subtotal", formatCurrency(Number(line.subtotal ?? line.unit_price * line.quantity))],
              ["Order status", statusLabel(salesDetail.order.order_status)],
            ].map(([label, value]) => (
              <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-words font-medium">{value}</dd></div>
            ))}
          </dl>
        </div>
      );
    }
    if (orderDetail) {
      const order = orderDetail.order;
      return (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-muted/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-semibold text-card-foreground">Order #{order.order_no}</h4>
                <p className="mt-1 text-xs text-muted-foreground">{orderDetail.customer?.customer_name ?? "Customer"} · {formatDate(order.order_date)}</p>
                <p className="mt-1 text-xs text-muted-foreground">{orderDetail.customer?.contact_number ?? "Contact not provided"}</p>
              </div>
              <span className="rounded-md bg-card px-2.5 py-1 text-xs font-semibold text-card-foreground">{statusLabel(order.order_status)}</span>
            </div>
            <p className="mt-3 text-xl font-semibold tabular-nums">{formatCurrency(Number(order.total_amount))}</p>
            <p className="mt-1 text-xs text-muted-foreground">Total value of the products included in this order.</p>
          </div>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="bg-muted/60 text-muted-foreground"><tr><th className="px-3 py-2">Product</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">Unit price</th><th className="px-3 py-2 text-right">Subtotal</th></tr></thead>
              <tbody>
                {orderDetail.lines.map((line) => (
                  <tr key={line.order_detail_id} className="border-t border-border">
                    <td className="px-3 py-2">{line.product?.product_name ?? "Product"}</td>
                    <td className="px-3 py-2 text-right">{line.quantity}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(Number(line.unit_price))}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(Number(line.subtotal ?? line.unit_price * line.quantity))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <h4 className="font-semibold">Delivery information</h4>
            {orderDetail.delivery ? (
              <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                {[
                  ["Tracking number", orderDetail.delivery.tracking_number],
                  ["Delivery status", statusLabel(orderDetail.delivery.delivery_status)],
                  ["Scheduled delivery", orderDetail.delivery.delivery_date ? formatDate(orderDetail.delivery.delivery_date) : "Not scheduled"],
                  ["Delivery address", orderDetail.delivery.delivery_address],
                  ["Customer contact", orderDetail.customer?.contact_number ?? "Not provided"],
                ].map(([label, value]) => (<div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-words text-sm font-medium">{value}</dd></div>))}
              </dl>
            ) : <p className="mt-2 text-sm text-muted-foreground">No delivery assignment has been created for this order.</p>}
          </div>
        </div>
      );
    }
    return null;
  };

  const renderKpi = (
    title: string,
    value: string,
    note: string,
    comparison: string,
    icon: ReactNode,
    onClick: () => void,
  ) => (
    <button
      type="button"
      onClick={onClick}
      className="group min-w-0 rounded-xl border border-border bg-card p-4 text-left shadow-[0_1px_2px_rgba(70,45,20,0.03)] transition duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_8px_22px_rgba(70,45,20,0.09)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transform-none motion-reduce:transition-none"
      aria-label={"Open " + title + " details"}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{title}</p>
        <span className="grid size-9 place-items-center rounded-lg bg-muted text-primary">{icon}</span>
      </div>
      {loading ? (
        <div className="mt-3 h-8 w-32 animate-pulse rounded-md bg-muted" />
      ) : (
        <p className="mt-3 text-[25px] font-semibold leading-tight tracking-tight text-card-foreground tabular-nums">{value}</p>
      )}
      <p className="mt-2 text-xs text-primary">{note}</p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">{comparison}</p>
        <span className="text-xs font-semibold text-primary transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none">View details →</span>
      </div>
    </button>
  );

  const renderBarChart = (
    title: string,
    description: string,
    items: Array<{ label: string; value: number; note?: string; onClick?: () => void }>,
    formatter: (value: number) => string,
    tint = "bg-primary",
  ) => {
    const max = Math.max(1, ...items.map((item) => item.value));
    return (
      <section className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-4">
          <h3 className="font-semibold text-card-foreground">{title}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        </div>
        {loading ? (
          <div className="flex h-48 items-end gap-3">
            {[42, 65, 34, 78, 52, 90, 61].map((height, index) => <div key={index} className="h-full flex-1 rounded-t bg-muted animate-pulse" style={{ maxHeight: height + "%" }} />)}
          </div>
        ) : items.length ? (
          <div className="flex h-48 min-w-0 items-end gap-2 overflow-x-auto pb-1">
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                title={item.label + ": " + formatter(item.value) + (item.note ? " · " + item.note : "")}
                onClick={item.onClick}
                disabled={!item.onClick}
                className="group flex h-full min-w-8 flex-1 flex-col items-center justify-end gap-2 rounded-md px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              >
                <span className="max-w-full truncate text-[9px] tabular-nums text-muted-foreground group-hover:font-semibold">{formatter(item.value)}</span>
                <span className="flex h-32 w-full items-end rounded-t bg-muted">
                  <span className={"w-full rounded-t transition-[height] duration-200 group-hover:brightness-110 motion-reduce:transition-none " + tint} style={{ height: item.value > 0 ? Math.max(4, (item.value / max) * 100) + "%" : "0%" }} />
                </span>
                <span className="max-w-full truncate text-[9px] text-muted-foreground group-hover:text-card-foreground">{item.label}</span>
              </button>
            ))}
          </div>
        ) : <p className="py-10 text-center text-sm text-muted-foreground">No records for this period.</p>}
      </section>
    );
  };

  const periodLabel = range.startDate === range.endDate
    ? range.startDate
    : range.startDate + " – " + range.endDate;

  const salesTrend = groupDailyTrend(
    (report?.daily_delivered_sales ?? []).map((item) => ({
      date: item.date,
      value: Number(item.sales_value),
      count: Number(item.transaction_count),
    })),
    range,
    trendGrouping,
  );
  const orderTrend = groupDailyTrend(
    (report?.daily_order_values ?? []).map((item) => ({
      date: item.date,
      value: Number(item.order_value),
      count: Number(item.order_count),
    })),
    range,
    trendGrouping,
  );


  const closeDrawer = () => {
    setDrawerMetric(null);
    setDrawerPath([]);
    setSearch("");
    setFilterValue("all");
  };

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <CalendarDays size={18} className="text-primary" />
              <h2 className="font-semibold text-card-foreground">Business intelligence</h2>
              <span className={"rounded-full px-2 py-1 text-[10px] font-semibold " + (liveStatus === "live" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : liveStatus === "connecting" ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200")}>
                {liveStatus === "live" ? "Live updates" : liveStatus === "connecting" ? "Connecting" : "Auto-refresh fallback"}
              </span>
              {backgroundRefreshing ? (
                <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
                  <LoaderCircle size={12} className="animate-spin motion-reduce:animate-none" />
                  Updating
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Philippine time · {periodLabel} · Values in PHP</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[160px_145px_145px_auto]">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">Quick range</span>
              <select className="min-h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground" value={preset} onChange={(event) => applyPreset(event.target.value as RangePreset)}>
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="thisWeek">This Week</option>
                <option value="lastWeek">Last Week</option>
                <option value="last30Days">Last 30 days</option>
                <option value="thisMonth">This Month</option>
                <option value="lastMonth">Last Month</option>
                <option value="thisYear">This Year</option>
                <option value="custom">Custom Range</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">From</span>
              <input className="min-h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground" type="date" value={range.startDate} max={range.endDate} onChange={(event) => { setPreset("custom"); onRangeChange({ startDate: event.target.value, endDate: range.endDate }); }} />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">To</span>
              <input className="min-h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground" type="date" value={range.endDate} min={range.startDate} onChange={(event) => { setPreset("custom"); onRangeChange({ startDate: range.startDate, endDate: event.target.value }); }} />
            </label>
            <button type="button" onClick={clearFilters} className="self-end rounded-lg border border-border px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-accent motion-reduce:transition-none">
              Clear filters
            </button>
          </div>
        </div>
      </section>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="rounded-xl border border-border bg-card p-4">
              <div className="h-4 w-28 animate-pulse rounded bg-muted" />
              <div className="mt-4 h-8 w-36 animate-pulse rounded bg-muted" />
              <div className="mt-3 h-3 w-44 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </div>
      ) : report && deliveryPerformance ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {renderKpi(
            "Recorded Sales",
            formatCurrency(currentSales),
            (report.orders.delivered_count ?? 0) + " delivered order transactions · Avg " + formatCurrency(averageDeliveredValue),
            percentageChange(currentSales, previousSales),
            <BarChart3 size={18} />,
            () => void openDrawer("sales"),
          )}
          {renderKpi(
            "Daily Order Value",
            formatCurrency(currentOrderValue),
            report.orders.non_cancelled_count + " non-cancelled orders · Avg " + formatCurrency(report.orders.average_order_value),
            percentageChange(currentOrderValue, previousOrderValue),
            <CalendarDays size={18} />,
            () => void openDrawer("orderValue"),
          )}
          {renderKpi(
            "Delivery Performance",
            Number(deliveryPerformance.on_time_rate).toFixed(1) + "%",
            deliveryPerformance.delivered_count + " delivered · " + deliveryPerformance.total_count + " delivery records",
            previousDeliveryPerformance
              ? percentageChange(Number(deliveryPerformance.on_time_rate), Number(previousDeliveryPerformance.on_time_rate)) + " on-time rate"
              : "On-time delivery rate",
            <Truck size={18} />,
            () => void openDrawer("deliveries"),
          )}
          {renderKpi(
            "Order Status Summary",
            String(report.orders.total_count),
            report.orders.status_breakdown.length + " current status group(s) · " + report.orders.cancelled_count + " cancelled",
            "Click to explore each order status",
            <Filter size={18} />,
            () => void openDrawer("statuses"),
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
          Dashboard metrics could not be loaded. Use Refresh to retry, or open Reports to see the detailed error.
          <button type="button" onClick={() => void onRefresh({ silent: false })} className="ml-3 inline-flex items-center gap-1 font-semibold underline"><RefreshCw size={13} /> Refresh</button>
        </div>
      )}

      <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-card-foreground">Trend interval</p>
          <p className="text-xs text-muted-foreground">Applies to sales and order value charts.</p>
        </div>
        <div className="inline-flex rounded-lg border border-border bg-muted/60 p-1" role="group" aria-label="Chart trend interval">
          {([
            ["day", "Daily"],
            ["week", "Weekly"],
            ["month", "Monthly"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={trendGrouping === value}
              onClick={() => setTrendGrouping(value)}
              className={
                "min-h-9 rounded-md px-3 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none " +
                (trendGrouping === value
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-accent")
              }
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        {renderBarChart(
          "Sales performance",
          "Recorded sales from orders currently marked delivered, by order date.",
          salesTrend.map((item) => ({
            label: item.label,
            value: item.value,
            note: item.count + " transaction(s)",
            onClick: () => void openDrawer("sales", { range: { startDate: item.startDate, endDate: item.endDate } }),
          })),
          formatCurrency,
        )}
        {renderBarChart(
          "Daily order value",
          "Submitted order totals excluding cancelled orders, by order date.",
          orderTrend.map((item) => ({
            label: item.label,
            value: item.value,
            note: item.count + " order(s)",
            onClick: () => void openDrawer("orderValue", { range: { startDate: item.startDate, endDate: item.endDate } }),
          })),
          formatCurrency,
          "bg-[#c18a4a]",
        )}
        {renderBarChart(
          "Product category performance",
          "Delivered sales by the category assigned to each product.",
          (report?.category_sales ?? []).map((item) => ({
            label: item.category_name,
            value: Number(item.sales_value),
            note: item.quantity_sold + " units",
            onClick: () => void openDrawer("sales", {
              initialPath: [{ type: "category", id: item.category_id, label: item.category_name }],
            }),
          })),
          formatCurrency,
          "bg-[#9b7044]",
        )}
        {renderBarChart(
          "Delivery status distribution",
          "Delivery records grouped by their current saved delivery status.",
          (deliveryPerformance?.status_breakdown ?? []).map((item) => ({
            label: statusLabel(item.status),
            value: Number(item.count),
            note: item.count + " delivery record(s)",
            onClick: () => void openDrawer("deliveries", {
              initialPath: [{ type: "deliveryStatus", id: item.status, label: statusLabel(item.status) }],
            }),
          })),
          (value) => String(value),
          "bg-[#6b8c72]",
        )}
      </div>

      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-card-foreground">Order status distribution</h3>
            <p className="mt-1 text-xs text-muted-foreground">Actual statuses currently present in the order records for this order-date range.</p>
          </div>
          <button type="button" onClick={() => void openDrawer("statuses")} className="text-xs font-semibold text-primary hover:underline">View all orders →</button>
        </div>
        {loading ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((item) => <div key={item} className="h-14 animate-pulse rounded-lg bg-muted" />)}
          </div>
        ) : report?.orders.status_breakdown.length ? (
          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {report.orders.status_breakdown.map((item) => {
              const share = report.orders.total_count > 0 ? (item.count / report.orders.total_count) * 100 : 0;
              return (
                <button key={item.status} type="button" onClick={() => void openDrawer("statuses", {
                  initialPath: [{ type: "status", id: item.status, label: statusLabel(item.status) }],
                })} className="rounded-lg border border-border bg-card p-3 text-left transition duration-150 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm motion-reduce:transform-none motion-reduce:transition-none">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">{statusLabel(item.status)}</span>
                    <strong className="text-sm tabular-nums text-card-foreground">{item.count}</strong>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-[#9b7044]" style={{ width: share + "%" }} />
                  </div>
                  <p className="mt-1 text-[10px] text-muted-foreground">{share.toFixed(1)}% of orders</p>
                </button>
              );
            })}
          </div>
        ) : <p className="py-8 text-center text-sm text-muted-foreground">No orders in the selected period.</p>}
      </section>

      {toast ? (
        <div className="fixed right-4 top-4 z-[90] flex max-w-sm items-start gap-3 rounded-xl border border-border bg-card p-3 shadow-xl" role="status" aria-live="polite">
          <span className={"mt-0.5 size-2 shrink-0 rounded-full " + (toast.tone === "success" ? "bg-emerald-500" : toast.tone === "error" ? "bg-rose-500" : "bg-amber-500")} />
          <p className="min-w-0 flex-1 text-sm">{toast.message}</p>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss notification" className="rounded p-1 text-muted-foreground hover:bg-muted"><X size={14} /></button>
        </div>
      ) : null}

      {drawerMetric ? (
        <div className="fixed inset-0 z-[80]">
          <button type="button" className="absolute inset-0 bg-black/35" aria-label="Close dashboard details" onClick={closeDrawer} />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="bi-drawer-title"
            className="absolute inset-y-0 right-0 flex w-full max-w-4xl flex-col border-l border-border bg-background shadow-2xl animate-in slide-in-from-right duration-250 motion-reduce:animate-none"
          >
            <header className="border-b border-border bg-card px-4 py-4 sm:px-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-primary">Hawaiian-Philippine Company · Business intelligence</p>
                  <h2 id="bi-drawer-title" className="mt-1 text-xl font-semibold">{breadcrumbTitle}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">{drawerRange.startDate} – {drawerRange.endDate}</p>
                </div>
                <button type="button" onClick={closeDrawer} aria-label="Close details" className="rounded-lg border border-border p-2 text-muted-foreground hover:bg-muted"><X size={18} /></button>
              </div>
              <nav aria-label="Detail breadcrumbs" className="mt-4 flex flex-wrap items-center gap-1 text-xs">
                <button type="button" onClick={() => setDrawerPath([])} className="font-semibold text-primary hover:underline">{breadcrumbTitle}</button>
                {drawerPath.map((crumb, index) => (
                  <span key={crumb.type + crumb.id} className="inline-flex items-center gap-1">
                    <ChevronRight size={13} className="text-muted-foreground" />
                    <button type="button" onClick={() => setDrawerPath(drawerPath.slice(0, index + 1))} className={index === drawerPath.length - 1 ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}>
                      {crumb.label}
                    </button>
                  </span>
                ))}
              </nav>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" disabled={!drawerPath.length} onClick={() => setDrawerPath((current) => current.slice(0, -1))} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-40">
                  <ArrowUp size={14} /> Roll up
                </button>
                <button type="button" onClick={() => void openDrawer(drawerMetric, { range: drawerRange, initialPath: drawerPath })} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold">
                  <RefreshCw size={13} /> Refresh details
                </button>
                <span className="text-[11px] text-muted-foreground">{drawerPath.length ? "Use breadcrumbs or Roll up to return to the previous level." : "Select a row to drill down."}</span>
              </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
              {drawerLoading ? (
                <div className="space-y-3">
                  <div className="h-20 animate-pulse rounded-xl bg-muted" />
                  {[0, 1, 2, 3, 4].map((item) => <div key={item} className="h-14 animate-pulse rounded-lg bg-muted" />)}
                </div>
              ) : drawerError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                  {drawerError}
                  <button type="button" onClick={() => void openDrawer(drawerMetric, { range: drawerRange, initialPath: drawerPath })} className="ml-2 font-semibold underline">Try again</button>
                </div>
              ) : (
                <>
                  {drawerMetric === "sales" && drawerPath.length === 3 ? renderDetail() : null}
                  {drawerMetric !== "sales" && orderDetail ? renderDetail() : null}

                  {viewRows.length || (drawerMetric === "sales" && drawerPath.length === 3 && salesDetail) ||
                  (drawerMetric !== "sales" && orderDetail) ? (
                    drawerMetric === "sales" && drawerPath.length === 3 && salesDetail ||
                    (drawerMetric !== "sales" && orderDetail) ? null : (
                      <section className="mt-4 overflow-hidden rounded-xl border border-border bg-card">
                        <div className="flex flex-col gap-3 border-b border-border p-3 sm:flex-row sm:items-end sm:justify-between">
                          <label className="min-w-0 flex-1 space-y-1">
                            <span className="text-xs font-medium text-muted-foreground">Search transactions, orders, customers, or products</span>
                            <span className="relative block">
                              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                              <input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by ID, name, product..." className="min-h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm" />
                            </span>
                          </label>
                          <div className="grid grid-cols-2 gap-2 sm:w-[300px]">
                            <label className="space-y-1">
                              <span className="text-xs text-muted-foreground">Filter</span>
                              <select value={filterValue} onChange={(event) => setFilterValue(event.target.value)} className="min-h-10 w-full rounded-lg border border-input bg-background px-2 text-xs">
                                <option value="all">All records</option>
                                {filterOptions.map((option) => <option key={option} value={option}>{statusLabel(option)}</option>)}
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span className="text-xs text-muted-foreground">Sort by</span>
                              <select value={sortBy} onChange={(event) => setSortBy(event.target.value)} className="min-h-10 w-full rounded-lg border border-input bg-background px-2 text-xs">
                                <option value="date_desc">Newest date</option>
                                <option value="amount_desc">Amount: high to low</option>
                                <option value="amount_asc">Amount: low to high</option>
                                <option value="name_asc">Name: A to Z</option>
                              </select>
                            </label>
                          </div>
                        </div>

                        {filteredRows.length ? (
                          <>
                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                                <thead className="bg-muted/60 text-xs text-muted-foreground">
                                  <tr>
                                    <th className="px-4 py-3 font-medium">Record</th>
                                    <th className="px-4 py-3 font-medium">Related information</th>
                                    <th className="px-4 py-3 font-medium">Date</th>
                                    <th className="px-4 py-3 font-medium">Status</th>
                                    <th className="px-4 py-3 text-right font-medium">Amount</th>
                                    <th className="px-4 py-3 text-right font-medium">Action</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {currentPageRows.map((row) => (
                                    <tr key={row.id} className="border-t border-border transition-colors hover:bg-muted/30 motion-reduce:transition-none">
                                      <td className="px-4 py-3 font-medium">{row.title}</td>
                                      <td className="px-4 py-3 text-muted-foreground">{row.subtitle}</td>
                                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">{row.date ? formatDate(row.date) : "—"}</td>
                                      <td className="px-4 py-3 text-xs">{row.status ?? "—"}</td>
                                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{row.amount === undefined ? "—" : formatCurrency(row.amount)}</td>
                                      <td className="px-4 py-3 text-right">
                                        <button type="button" onClick={row.onClick} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">View <ChevronRight size={13} /></button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            <div className="flex flex-col gap-2 border-t border-border p-3 sm:flex-row sm:items-center sm:justify-between">
                              <p className="text-xs text-muted-foreground">Showing {Math.min(filteredRows.length, page * PAGE_SIZE + 1)}–{Math.min(filteredRows.length, (page + 1) * PAGE_SIZE)} of {filteredRows.length} records</p>
                              <div className="flex items-center gap-2">
                                <button type="button" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))} className="rounded-md border border-border px-3 py-1.5 text-xs disabled:opacity-40">Previous</button>
                                <span className="text-xs tabular-nums text-muted-foreground">Page {page + 1} of {pageCount}</span>
                                <button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))} className="rounded-md border border-border px-3 py-1.5 text-xs disabled:opacity-40">Next</button>
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className="p-10 text-center">
                            <p className="font-medium">No records found</p>
                            <p className="mt-1 text-sm text-muted-foreground">Try changing the search text or filters.</p>
                            <button type="button" onClick={() => { setSearch(""); setFilterValue("all"); }} className="mt-3 text-xs font-semibold text-primary underline">Reset filters</button>
                          </div>
                        )}
                      </section>
                    )
                  ) : (
                    <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">No records exist for the selected period.</div>
                  )}
                </>
              )}
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-4 py-3 sm:px-6">
              <p className="text-[11px] text-muted-foreground">Exports use the current search and filter results.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!filteredRows.length} onClick={() => {
                  const ok = exportXlsx(breadcrumbTitle + " Report", drawerRange, exportRecords);
                  if (ok) notify("Excel report exported successfully.");
                }} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-40">
                  <FileSpreadsheet size={14} /> Export Excel
                </button>
                <button type="button" disabled={!filteredRows.length} onClick={() => {
                  const ok = exportPdf(breadcrumbTitle + " Report", drawerRange, exportRecords);
                  if (ok) notify("Print dialog opened. Choose Save as PDF to create the PDF report.");
                  else notify("Allow pop-ups to open the printable PDF report.", "warning");
                }} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-40">
                  <FileText size={14} /> Export PDF
                </button>
                <button type="button" onClick={closeDrawer} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90">
                  Done
                </button>
              </div>
            </footer>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
