// Local source readers. Workbook formulas are never evaluated.
const contentSourceFileLimit = 8 * 1024 * 1024;
function contentSourcePath(value) {
  return typeof value === "string" && value.length <= 240 &&
    value.split("/").every((part) => part && part !== "." && part !== ".." && !/[\\:\u0000-\u001f\u007f]/.test(part));
}
function contentSourceDelimited(text, delimiter) {
  const rows = [];
  let row = [], cell = "", quoted = false, closed = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === undefined) throw Error("A quoted spreadsheet cell is incomplete.");
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (char === delimiter || char === "\r" || char === "\n" || char === undefined) {
      row.push(cell);
      cell = "";
      closed = false;
      if (char !== delimiter) {
        if (row.some((value) => value.trim())) rows.push(row);
        if (rows.length > 10000) throw Error("Use a table with at most 10,000 rows.");
        row = [];
        if (char === "\r" && text[i + 1] === "\n") i++;
      }
    } else if (char === '"' && !cell && !closed) quoted = true;
    else if (char === '"' || closed) throw Error("The spreadsheet contains an invalid quoted cell.");
    else cell += char;
  }
  return rows;
}
function contentSourceField(rows, binding) {
  const [header = [], ...records] = rows;
  function column(name) {
    const index = header.findIndex((value) => value?.trim() === name);
    if (index === -1) throw Error("Missing column “" + name + "”.");
    if (header.findLastIndex((value) => value?.trim() === name) !== index) throw Error("Duplicate column “" + name + "”.");
    return index;
  }
  const key = column(binding.keyColumn), field = column(binding.field);
  const matches = records.filter((row) => row[key]?.trim() === binding.key);
  if (matches.length !== 1) throw Error((matches.length ? "Duplicate key “" : "Missing key “") + binding.key + "”.");
  if (matches[0][field] == null) throw Error("The selected cell has no saved value.");
  return matches[0][field].replace(/\r\n?/g, "\n").trim();
}
async function contentSourceWorkbook(file, reserve) {
  const zip = await JSZip.loadAsync(file);
  if (Object.keys(zip.files).length > 1000) throw Error("This workbook has too many parts.");
  let expanded = 0;
  async function xml(path, optional = false) {
    const entry = zip.file(path);
    if (!entry && optional) return null;
    if (!entry) throw Error("This workbook is missing a required part.");
    const chunks = [];
    await new Promise((resolve, reject) => {
      const stream = entry.internalStream("string");
      stream.on("data", (chunk) => {
        expanded += chunk.length;
        try {
          if (expanded > 16 * 1024 * 1024) throw Error("This workbook exceeds the expanded XML limit.");
          reserve(chunk.length);
          chunks.push(chunk);
        } catch (error) {
          stream.pause();
          reject(error);
        }
      }).on("error", reject).on("end", resolve).resume();
    });
    const text = chunks.join("");
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error("Unsupported workbook markup.");
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.querySelector("parsererror")) throw Error("Invalid workbook XML.");
    return doc;
  }
  const workbook = await xml("xl/workbook.xml");
  const relationships = await xml("xl/_rels/workbook.xml.rels");
  const shared = await xml("xl/sharedStrings.xml", true);
  const styles = await xml("xl/styles.xml", true);
  const string = (node) => Array.from(node?.querySelectorAll("t") || [], (part) => part.textContent).join("");
  const strings = Array.from(shared?.querySelectorAll("si") || [], string);
  const formats = new Map(Array.from(styles?.querySelectorAll("numFmt") || [], (node) =>
    [node.getAttribute("numFmtId"), node.getAttribute("formatCode")]));
  const cellStyles = Array.from(styles?.querySelectorAll("cellXfs > xf") || [], (node) => node.getAttribute("numFmtId"));
  function display(value, cell) {
    const type = cell.getAttribute("t");
    if (type === "inlineStr") return string(cell.querySelector("is"));
    if (value == null || type === "e") return undefined;
    if (type === "s") return strings[Number(value)];
    if (type === "b") return value === "1" ? "TRUE" : "FALSE";
    if (type === "str" || type === "d") return value;
    const id = cellStyles[Number(cell.getAttribute("s"))];
    const format = formats.get(id)?.split(";")[0] || "";
    const number = Number(value);
    if (!Number.isFinite(number)) return value;
    const money = /[$€£]/.exec(format.replace(/\[\$/g, "["))?.[0] || (["5", "6", "7", "8"].includes(id) ? "$" : "");
    const decimals = /\.([0#]+)/.exec(format)?.[1].length ?? (["7", "8", "10"].includes(id) ? 2 : 0);
    if (money || /%/.test(format) || ["9", "10"].includes(id)) {
      const options = money ? { style: "currency", currency: { "$": "USD", "€": "EUR", "£": "GBP" }[money] } : { style: "percent" };
      return new Intl.NumberFormat("en-US", { ...options, minimumFractionDigits: Math.min(decimals, 10), maximumFractionDigits: Math.min(decimals, 10) }).format(number);
    }
    if (["14", "15", "16", "17", "22"].includes(id) || /(?:y{2,4}.*[md]|[md].*y{2,4})/i.test(format)) {
      const is1904 = ["1", "true"].includes(workbook.querySelector("workbookPr")?.getAttribute("date1904"));
      const origin = is1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, number < 60 ? 31 : 30);
      const date = new Date(origin + number * 86400000);
      if (Number.isFinite(date.getTime())) return date.toISOString().slice(0, 10);
    }
    if (/^0+$/.test(format) && !value.includes(".")) return value.padStart(format.length, "0");
    return value;
  }
  const sheets = new Map();
  return async (name) => {
    if (sheets.has(name)) return sheets.get(name);
    const sheet = name ? Array.from(workbook.querySelectorAll("sheet")).find((node) => node.getAttribute("name") === name)
      : workbook.querySelector("sheet");
    if (!sheet) throw Error("Worksheet “" + name + "” was not found.");
    const ids = Array.from(sheet.attributes).filter((attribute) => attribute.localName === "id");
    const relation = Array.from(relationships.querySelectorAll("Relationship")).find((node) => node.getAttribute("Id") === ids[0]?.value);
    const target = relation?.getAttribute("Target") || "";
    const path = target.startsWith("/") ? target.slice(1) : "xl/" + target;
    if (!relation?.getAttribute("Type")?.endsWith("/worksheet") || relation.getAttribute("TargetMode") === "External" ||
        !contentSourcePath(path) || !path.startsWith("xl/") || !path.endsWith(".xml")) throw Error("Unsupported worksheet location.");
    const doc = await xml(path);
    const rows = [];
    for (const node of doc.querySelectorAll("sheetData > row")) {
      const row = [];
      for (const cell of node.querySelectorAll(":scope > c")) {
        const address = /^([A-Z]{1,3})\d+$/.exec(cell.getAttribute("r") || "");
        if (!address) continue;
        const index = [...address[1]].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;
        if (index >= 1000) throw Error("Use a worksheet with at most 1,000 columns.");
        row[index] = display(cell.querySelector("v")?.textContent, cell);
      }
      if (row.some((value) => value != null && value.trim())) rows.push(row);
      if (rows.length > 10000) throw Error("Use a worksheet with at most 10,000 rows.");
    }
    sheets.set(name, rows);
    return rows;
  };
}
