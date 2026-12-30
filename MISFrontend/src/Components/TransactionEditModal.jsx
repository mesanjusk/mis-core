// src/Components/TransactionEditModal.jsx
import { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Autocomplete, TextField } from "@mui/material";
import EditFormDialog, { FieldRow } from "./ui/EditFormDialog";

export default function TransactionEditModal({
  open,
  onClose,
  onSave,
  initialData,
  customers = [],
  accountOptions = [],   // preferred: [{uuid, name, group}] covering both accounts & customers
}) {
  const [form, setForm] = useState(() => ({
    Transaction_id: "",
    Transaction_uuid: "", // ✅ FIX ADDED
    Transaction_date: "",
    Amount: 0,
    Description: "",
    Credit_id: "",
    Debit_id: "",
  }));

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && initialData) {
      setForm({
        Transaction_id: initialData.Transaction_id || "",
        Transaction_uuid: initialData.Transaction_uuid || "", // ✅ FIX
        Transaction_date: normalizeDateInput(initialData.Transaction_date),
        Amount: Number(
          initialData.Amount ||
          initialData.CreditAmount ||
          initialData.DebitAmount ||
          0
        ),
        Description: initialData.Description || "",
        Credit_id: initialData.Credit_id || "",
        Debit_id: initialData.Debit_id || "",
      });
    }
  }, [open, initialData]);

  // Use accountOptions when provided (covers both chart-of-accounts and customers).
  // Fall back to the legacy customers prop for backward compatibility.
  const dropdownOptions = useMemo(() => {
    if (accountOptions.length) return accountOptions;
    return [...customers]
      .sort((a, b) => String(a.Customer_name || "").localeCompare(String(b.Customer_name || ""), "en", { sensitivity: "base" }))
      .map((c) => ({ uuid: c.Customer_uuid, name: c.Customer_name, group: 'Customer' }));
  }, [accountOptions, customers]);

  if (!open) return null;

  const canSave =
    Boolean(form.Transaction_date) &&
    Number(form.Amount) > 0 &&
    Boolean(form.Credit_id) &&
    Boolean(form.Debit_id);

  const handleChange = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (!canSave || saving) return;

    const payload = {
      Transaction_id: form.Transaction_id,
      Transaction_uuid: form.Transaction_uuid, // ✅ FIX (IMPORTANT)
      Transaction_date: new Date(form.Transaction_date).toISOString(),
      Amount: Number(form.Amount),
      Description: form.Description || "",
      Credit_id: form.Credit_id,
      Debit_id: form.Debit_id,
    };

    setSaving(true);
    try { await onSave?.(payload); } finally { setSaving(false); }
  };

  const account = (key, label) => (
    <Autocomplete
      size="small"
      options={dropdownOptions}
      value={dropdownOptions.find((opt) => opt.uuid === form[key]) || null}
      onChange={(_event, opt) => handleChange(key, opt?.uuid || "")}
      getOptionLabel={(opt) => opt?.name || ""}
      isOptionEqualToValue={(opt, value) => opt.uuid === value.uuid}
      renderOption={(props, opt) => <li {...props} key={opt.uuid}>{opt.name}</li>}
      renderInput={(params) => <TextField {...params} label={label} />}
    />
  );

  return (
    <EditFormDialog title="Edit Transaction" subtitle={`Transaction ${form.Transaction_id}`} onClose={onClose} onSubmit={handleSave} submitLabel="Save" busy={saving} disabled={!canSave}>
      <FieldRow>
        <TextField size="small" label="Date" type="date" InputLabelProps={{ shrink: true }} value={form.Transaction_date} onChange={(e) => handleChange("Transaction_date", e.target.value)} />
        <TextField size="small" label="Amount (₹)" type="number" inputProps={{ step: "any" }} value={form.Amount} onChange={(e) => handleChange("Amount", e.target.value)} />
      </FieldRow>
      <TextField size="small" label="Description" value={form.Description} onChange={(e) => handleChange("Description", e.target.value)} />
      {account("Credit_id", "Credit account")}
      {account("Debit_id", "Debit account")}
    </EditFormDialog>
  );
}

TransactionEditModal.propTypes = {
  open: PropTypes.bool,
  onClose: PropTypes.func,
  onSave: PropTypes.func,
  initialData: PropTypes.object,
  customers: PropTypes.array,
  accountOptions: PropTypes.array,
};

function normalizeDateInput(date) {
  if (!date) return "";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
