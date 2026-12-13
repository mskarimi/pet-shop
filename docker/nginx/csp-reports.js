function summarize(report, modern) {
  const directive = modern ? report?.effectiveDirective : report?.["effective-directive"];
  const blocked = modern ? report?.blockedURL : report?.["blocked-uri"];
  if (report?.disposition !== "report" || typeof directive !== "string" ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(directive)) {
    return null;
  }

  const source = ["inline", "eval", "wasm-eval", "trusted-types-sink", "trusted-types-policy"]
    .includes(blocked) ? blocked : "other";
  return { directive, source };
}

function collect(r) {
  if (r.method !== "POST") {
    r.headersOut.Allow = "POST";
    return r.return(405);
  }

  const mediaType = (r.headersIn["Content-Type"] || "").split(";")[0].trim().toLowerCase();
  const modern = mediaType === "application/reports+json";
  if (!modern && mediaType !== "application/csp-report") {
    return r.return(415);
  }

  let payload;
  try {
    payload = JSON.parse(r.requestText);
  } catch (error) {
    return r.return(400);
  }

  if (modern && (!Array.isArray(payload) || payload.length > 50)) {
    return r.return(400);
  }
  const reports = modern
    ? payload.filter((entry) => entry?.type === "csp-violation").map((entry) => entry.body)
    : [payload?.["csp-report"]];
  const violations = reports.map((report) => summarize(report, modern)).filter(Boolean);
  if (!violations.length) {
    return r.return(400);
  }

  r.variables.csp_report_summary = JSON.stringify(violations);
  r.variables.csp_report_format = modern ? "reporting-api" : "legacy";
  return r.return(204);
}

export default { collect };
