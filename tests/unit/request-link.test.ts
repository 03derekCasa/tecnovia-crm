import { describe, expect, it } from "vitest";
import { requestToLink } from "@/lib/sales/request-link";

const CONTACT = "11111111-1111-4111-8111-111111111111";
const REQ = "88888888-8888-4888-8888-888888888888";

describe("requestToLink", () => {
  it("links an admin's contact customer to a request without contact", () => {
    expect(requestToLink({ isAdmin: true, contactId: CONTACT, request: { id: REQ, contactId: null } })).toBe(REQ);
  });

  it("does not link for non-admins", () => {
    expect(requestToLink({ isAdmin: false, contactId: CONTACT, request: { id: REQ, contactId: null } })).toBeNull();
  });

  it("does not link a company-only customer", () => {
    expect(requestToLink({ isAdmin: true, contactId: "", request: { id: REQ, contactId: null } })).toBeNull();
  });

  it("keeps a request that already has a contact", () => {
    expect(requestToLink({ isAdmin: true, contactId: CONTACT, request: { id: REQ, contactId: CONTACT } })).toBeNull();
  });

  it("does nothing without a readable request", () => {
    expect(requestToLink({ isAdmin: true, contactId: CONTACT, request: null })).toBeNull();
  });
});
