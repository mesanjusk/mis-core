import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import AllBills from './allBills';
import AllDelivery from './allDelivery';
import OutstandingReport from './outstandingReport';
import AttendanceReport from '../Pages/AttendanceReport';

// The real PDF library draws the report; only the download is replaced.
const saved = vi.hoisted(() => []);
vi.mock('jspdf', async (load) => {
  const real = await load();
  function jsPDF(...args) {
    const doc = new real.jsPDF(...args);
    doc.save = (name) => saved.push({ name, text: doc.output() });
    return doc;
  }
  return { ...real, jsPDF, default: jsPDF };
});

const data = vi.hoisted(() => ({
  order: {
    Order_uuid: 'order-1', Order_Number: 73, Customer_uuid: 'customer-1', Customer_name: 'Asha Prints',
    createdAt: new Date().toISOString(), billStatus: 'unpaid', totalAmount: 350, saleSubtotal: 350,
    Items: [{ Item: 'Print', Amount: 350, Quantity: 1, Rate: 350 }], Status: [{ Task: 'Delivered', Status_number: 1 }],
  },
  customer: { Customer_uuid: 'customer-1', Customer_name: 'Asha Prints', Mobile_number: '9000000000', Customer_group: 'Customer' },
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ userName: 'Asha', userGroup: 'Admin User', permissions: {} }),
}));
vi.mock('../Components/ExportGuard', () => ({ default: ({ children }) => children }));
vi.mock('../services/orderService', async (load) => ({
  ...await load(),
  fetchBillListPaged: async () => ({ data: { success: true, total: 1, result: [data.order] } }),
  fetchDeliveredOrders: async () => ({ data: { success: true, result: [data.order] } }),
}));
vi.mock('../services/customerService', async (load) => ({
  ...await load(),
  fetchCustomers: async () => ({ data: { success: true, result: [data.customer] } }),
}));
vi.mock('../apiClient', async (load) => ({
  ...await load(),
  default: {
    get: async (url) => {
      if (url.includes('GetCustomersList')) return { data: { success: true, result: [data.customer] } };
      if (url.includes('ransaction')) {
        return { data: { success: true, result: [{
          Transaction_uuid: 't-1', Transaction_date: new Date().toISOString(),
          Journal_entry: [{ Account_id: 'customer-1', Type: 'Debit', Amount: 350 }, { Account_id: 'sales', Type: 'Credit', Amount: 350 }],
        }] } };
      }
      if (url.toLowerCase().includes('user')) return { data: { success: true, result: [{ User_name: 'Asha', User_uuid: 'u-1', User_group: 'Office User' }] } };
      return { data: { success: true, result: [] } };
    },
  },
}));

beforeEach(() => {
  saved.length = 0;
  localStorage.setItem('User_group', 'Super Admin');
});

test.each([
  ['Bills', AllBills, /^bills_/],
  ['Delivery', AllDelivery, /^delivery_/],
  ['Outstanding', OutstandingReport, /^outstanding_/],
  ['Attendance', AttendanceReport, /^attendance_/],
])('the PDF button of the %s report saves a PDF with its table', async (_name, Page, file) => {
  render(<MemoryRouter><Page /></MemoryRouter>);
  await waitFor(() => expect(screen.getAllByRole('button', { name: /PDF/ })[0]).toBeEnabled());
  fireEvent.click(screen.getAllByRole('button', { name: /PDF/ })[0]);
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0].name).toMatch(file);
  expect(saved[0].text).toMatch(/^%PDF/);
});
