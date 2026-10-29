/**
 * Request to link to the quote's customer: only an admin can link, only to a contact customer,
 * and only when the opportunity's request exists and has no contact yet. Returns the request id or null.
 */
export function requestToLink(args: {
  isAdmin: boolean;
  contactId: string;
  request: { id: string; contactId: string | null } | null;
}): string | null {
  const { isAdmin, contactId, request } = args;
  if (!isAdmin || !contactId || !request || request.contactId) return null;
  return request.id;
}
