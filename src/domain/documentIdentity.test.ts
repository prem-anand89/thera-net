import { describe, expect, it } from 'vitest';
import { nameWithQualification, printedDesignation, printedRegistrationNo, printedSignature } from './documentIdentity';

const clinic = {
  registrationNo: 'KPME/1234',
  registrationPrint: 'therapist' as const,
  invoiceSignatory: 'clinic' as const,
  signaturePath: 'c1/signature.png',
  signatoryName: 'A. Owner',
};
const therapist = {
  name: 'Dheeraj Davis',
  registrationNo: 'TNPC/4471',
  qualification: 'MPT (Ortho)',
  designation: null,
  signaturePath: 'c1/therapist-signature-t1.png',
};

describe('printedRegistrationNo', () => {
  it("prints the therapist's own number by default", () => {
    expect(printedRegistrationNo({ ...clinic, registrationPrint: undefined }, therapist)).toEqual({ signature: 'TNPC/4471' });
  });
  it("prints the clinic number in place of the therapist's", () => {
    expect(printedRegistrationNo({ ...clinic, registrationPrint: 'clinic' }, therapist)).toEqual({ signature: 'KPME/1234' });
  });
  it("falls back to the therapist's number when the clinic chose its own but left it empty", () => {
    expect(printedRegistrationNo({ ...clinic, registrationPrint: 'clinic', registrationNo: ' ' }, therapist)).toEqual({
      signature: 'TNPC/4471',
    });
  });
  it('prints both, each in its place', () => {
    expect(printedRegistrationNo({ ...clinic, registrationPrint: 'both' }, therapist)).toEqual({
      letterhead: 'KPME/1234',
      signature: 'TNPC/4471',
    });
  });
  it('prints nothing when there is no number', () => {
    expect(printedRegistrationNo(clinic, { registrationNo: null })).toEqual({ signature: undefined });
  });
});

describe('designation and name', () => {
  it('blank designation prints as Physiotherapist', () => {
    expect(printedDesignation({ designation: '  ' })).toBe('Physiotherapist');
    expect(printedDesignation({ designation: 'S&C Coach' })).toBe('S&C Coach');
  });
  it('adds the qualification after the name', () => {
    expect(nameWithQualification(therapist)).toBe('Dheeraj Davis, MPT (Ortho)');
    expect(nameWithQualification({ name: 'A', qualification: null })).toBe('A');
  });
});

describe('printedSignature', () => {
  it("clinical documents carry the therapist's own signature and details", () => {
    expect(printedSignature(clinic, therapist, 'clinical')).toEqual({
      signer: 'therapist',
      imagePath: 'c1/therapist-signature-t1.png',
      name: 'Dheeraj Davis, MPT (Ortho)',
      detail: 'Physiotherapist · Reg. No. TNPC/4471',
    });
  });
  it("a clinical document never falls back to the clinic's signature", () => {
    const s = printedSignature(clinic, { ...therapist, signaturePath: null }, 'clinical');
    expect(s.signer).toBe('therapist');
    expect(s.imagePath).toBeUndefined();
    expect(printedSignature(clinic, null, 'clinical')).toEqual({ signer: 'therapist' });
  });
  it('bills use the clinic signatory by default, even for an admin therapist', () => {
    expect(printedSignature(clinic, therapist, 'bill', { therapistIsAdmin: true })).toEqual({
      signer: 'clinic',
      imagePath: 'c1/signature.png',
      name: 'A. Owner',
    });
  });
  it("with partners signing, a partner's own bill carries their signature", () => {
    const s = printedSignature({ ...clinic, invoiceSignatory: 'partners' }, therapist, 'bill', { therapistIsAdmin: true });
    expect(s.signer).toBe('therapist');
    expect(s.imagePath).toBe('c1/therapist-signature-t1.png');
  });
  it("with partners signing, staff bills, shared bills and partners without a signature keep the clinic's", () => {
    const partners = { ...clinic, invoiceSignatory: 'partners' as const };
    expect(printedSignature(partners, therapist, 'bill', { therapistIsAdmin: false }).signer).toBe('clinic');
    expect(printedSignature(partners, therapist, 'bill').signer).toBe('clinic');
    expect(printedSignature(partners, null, 'bill', { therapistIsAdmin: true }).signer).toBe('clinic');
    expect(
      printedSignature(partners, { ...therapist, signaturePath: null }, 'bill', { therapistIsAdmin: true }).signer
    ).toBe('clinic');
  });
  it('session logs keep the clinic signatory', () => {
    expect(printedSignature({ ...clinic, invoiceSignatory: 'partners' }, therapist, 'sessionLog', { therapistIsAdmin: true }).signer).toBe(
      'clinic'
    );
  });
});
