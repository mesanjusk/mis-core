import { describe, expect, it } from 'vitest';
import { daysToConfirm, orderNo } from './orderNo';

describe('order and enquiry numbers', () => {
  it('shows the order number, else the enquiry number', () => {
    expect(orderNo({ Order_Number: 45, Enquiry_Number: 3 })).toBe('45');
    expect(orderNo({ Enquiry_Number: 3 })).toBe('E-3');
    expect(orderNo(null)).toBe('');
  });
  it('counts days to confirm only for an order made from an enquiry', () => {
    expect(daysToConfirm({ Order_Number: 1, enquiryDate: '2026-12-01T10:00:00Z', createdAt: '2026-12-05T06:00:00Z' })).toBe(4);
    expect(daysToConfirm({ Enquiry_Number: 1, enquiryDate: '2026-12-01', createdAt: '2026-12-05' })).toBeNull();
    expect(daysToConfirm({ Order_Number: 1, createdAt: '2026-12-05' })).toBeNull();
  });
});
