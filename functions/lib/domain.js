function normalizeDomain(domain) {
  return domain.trim().toLowerCase().replace(/\.+$/, "");
}

function emailDomain(email) {
  const separator = email.lastIndexOf("@");
  if (
    separator <= 0 ||
    separator !== email.indexOf("@") ||
    email.length === separator + 1
  ) {
    return null;
  }
  return normalizeDomain(email.substring(separator + 1));
}

function isApprovedDomain(domain, approvedDomains) {
  if (typeof domain !== "string" || !Array.isArray(approvedDomains)) {
    return false;
  }
  const normalizedDomain = normalizeDomain(domain);
  return approvedDomains.some((approved) => {
    if (typeof approved !== "string") {
      return false;
    }
    const normalizedApproved = normalizeDomain(approved);
    return (
      normalizedApproved.length > 0 &&
      (normalizedDomain === normalizedApproved ||
        normalizedDomain.endsWith(`.${normalizedApproved}`))
    );
  });
}

function reservationExpiry(createdAt, expiresAt) {
  if (expiresAt instanceof Date) {
    return expiresAt;
  }
  if (createdAt instanceof Date) {
    return new Date(createdAt.getTime() + 48 * 60 * 60 * 1000);
  }
  return null;
}

module.exports = {
  normalizeDomain,
  emailDomain,
  isApprovedDomain,
  reservationExpiry,
};
