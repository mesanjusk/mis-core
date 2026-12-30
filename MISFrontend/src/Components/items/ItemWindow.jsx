import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControlLabel,
  IconButton, InputAdornment, LinearProgress, MenuItem, Stack, Tab, Tabs, TextField, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import api from '../../apiClient.js';
import { useAuth } from '../../context/AuthContext';
import { useListNames } from '../../utils/masterLists';
import { FieldRow } from '../ui/EditFormDialog';
import WorkStepsEditor from '../orders/WorkStepsEditor';
import ItemPricesButton from '../itemPrices/ItemPricesButton';
import ItemDesignsPanel from '../itemDesigns/ItemDesignsPanel';
import { errorText, loadWebsiteDetails, saveItemPhotos } from '../websiteDetails/websiteDetailsApi';
import ItemPhotos from './ItemPhotos';

const AddOnsPanel = lazy(() => import('../itemDesigns/AddOnsPanel'));
const WebsiteItemForm = lazy(() => import('../websiteDetails/WebsiteItemForm'));

const EMPTY = { Item_name: '', Item_group: '', unit: 'Nos', defaultSaleRate: '' };
const NEW_WEB = { status: 'published', photos: [] };
const WEDDING_ITEM = /^\s*wedding cards?\s*$/i;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const formOf = (item) => ({ Item_name: item.Item_name || '', Item_group: item.Item_group || '', unit: item.unit || 'Nos', defaultSaleRate: item.defaultSaleRate || '' });
const detailsOf = (form) => ({ ...form, Item_name: form.Item_name.trim(), defaultSaleRate: Number(form.defaultSaleRate) || 0 });

function Panel({ id, tab, children }) {
  // Kept on screen but hidden, so changing tabs never loses what was typed.
  return <Box role="tabpanel" id={`item-panel-${id}`} aria-labelledby={`item-tab-${id}`} hidden={tab !== id}>{children}</Box>;
}
Panel.propTypes = { id: PropTypes.string.isRequired, tab: PropTypes.string.isRequired, children: PropTypes.node };

/**
 * One window to add an item and to change it: details, work, photos and designs,
 * add-ons. One Save button keeps the details, work and photos together. Designs
 * and add-ons save by themselves, so they open once the item exists.
 */
export default function ItemWindow({ itemId = '', onClose }) {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const units = useListNames('units');
  const [id, setId] = useState(itemId);
  const [item, setItem] = useState(null);
  const [tab, setTab] = useState('details');
  const [visited, setVisited] = useState({});
  const [groups, setGroups] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [stock, setStock] = useState({ stockTracked: false, openingStock: '' });
  const [work, setWork] = useState([]);
  const [wholeGroup, setWholeGroup] = useState(false);
  const [web, setWeb] = useState(itemId ? null : NEW_WEB);
  const [savedWeb, setSavedWeb] = useState(NEW_WEB);
  const [duplicate, setDuplicate] = useState(null);
  const [error, setError] = useState('');
  const [webError, setWebError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [designing, setDesigning] = useState(false);
  const [addingDesigns, setAddingDesigns] = useState(false);
  const [allFields, setAllFields] = useState(false);

  const isNew = !id;
  const group = groups.find((g) => g.Item_group === form.Item_group);
  // The kind of item comes from its group (Master Lists, "New items are").
  const itemType = item ? item.itemType || 'finished_item' : group?.defaultItemType || 'finished_item';
  const finished = itemType === 'finished_item';
  const wedding = WEDDING_ITEM.test(item?.Item_name || '');
  const onWebsite = finished && isAdmin;

  const loadWeb = useCallback(async (itemUuid) => {
    setWebError('');
    try {
      const { status, photos } = await loadWebsiteDetails(itemUuid);
      setWeb({ status, photos }); setSavedWeb({ status, photos });
    } catch (e) { setWebError(errorText(e, 'The photos could not be loaded.')); }
  }, []);

  const showItem = useCallback((result) => {
    setItem(result); setForm(formOf(result)); setWork(result.workSteps || []); setWholeGroup(false);
    if (isAdmin && (result.itemType || 'finished_item') === 'finished_item' && !WEDDING_ITEM.test(result.Item_name || '')) return loadWeb(result.Item_uuid);
    return undefined;
  }, [isAdmin, loadWeb]);

  useEffect(() => {
    api.get('/api/itemgroup/GetItemgroupList')
      .then(({ data }) => { if (data?.success) setGroups(data.result || []); })
      .catch(() => setError('The item groups could not be loaded. Close this window and try again.'));
  }, []);

  useEffect(() => {
    if (!itemId) return undefined;
    let live = true;
    api.get(`/api/items/${itemId}`, { cache: false })
      .then(({ data }) => { if (live && data.success) showItem(data.result); })
      .catch((e) => { if (live) setError(errorText(e, 'The item could not be opened. Close this window and try again.')); });
    return () => { live = false; };
  }, [itemId, showItem]);

  // Say so while the name is typed when the item is already there.
  const name = form.Item_name.trim();
  useEffect(() => {
    setDuplicate(null);
    if (!isNew || !name) return undefined;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get('/api/items/name-check', { params: { name }, cache: false });
        if (live && data?.exists) setDuplicate(data.item || { Item_name: name });
      } catch { /* the server still refuses a second one on Save */ }
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [isNew, name]);

  const set = (k) => (e) => { const { value } = e.target; setForm((f) => ({ ...f, [k]: value })); };
  const chooseGroup = (e) => {
    const { value } = e.target;
    setForm((f) => ({ ...f, Item_group: value }));
    const chosen = groups.find((g) => g.Item_group === value);
    if (isNew && typeof chosen?.stockTrackedDefault === 'boolean') setStock((s) => ({ ...s, stockTracked: chosen.stockTrackedDefault }));
  };

  const changed = useMemo(() => {
    if (!item) return {};
    const was = detailsOf(formOf(item));
    return Object.fromEntries(Object.entries(detailsOf(form)).filter(([k, v]) => v !== was[k]));
  }, [form, item]);
  const workChanged = Boolean(item) && (wholeGroup || !same(work, item.workSteps || []));
  const webChanged = Boolean(web) && !same(web, savedWeb);
  const dirty = isNew
    ? Boolean(name || form.Item_group || work.length || web?.photos.length)
    : Object.keys(changed).length > 0 || workChanged || webChanged;

  const close = () => {
    if (saving) return;
    if ((dirty || uploading || designing || addingDesigns) && !window.confirm('Close this window? Changes you have not saved are lost.')) return;
    onClose();
  };

  const go = (next) => { setTab(next); setVisited((v) => ({ ...v, [next]: true })); };

  const check = () => {
    const problem = !name ? 'Write the item name.' : !form.Item_group ? 'Choose the item group.'
      : isNew && duplicate ? `An item named "${duplicate.Item_name}" already exists. Change the name or open that item.` : '';
    if (problem) { go('details'); toast.error(problem); }
    return !problem;
  };

  async function create(andDesigns) {
    let created;
    try {
      const { data } = await api.post('/api/items/addItem', {
        ...detailsOf(form), itemType, stockTracked: stock.stockTracked, openingStock: stock.stockTracked ? Number(stock.openingStock) || 0 : 0,
        // Left empty, the server starts with the list of the item's group.
        ...(work.length ? { workSteps: work } : {}),
      });
      created = data.result;
    } catch (e) {
      if (e?.response?.status === 409 && e.response.data?.item) setDuplicate(e.response.data.item);
      toast.error(errorText(e, 'The item could not be saved.'));
      return;
    }
    if (onWebsite && !WEDDING_ITEM.test(created.Item_name) && !same(web, NEW_WEB)) {
      try {
        await saveItemPhotos(created.Item_uuid, web);
      } catch (e) {
        if (!e?.response?.data?.pendingApproval) {
          // The item is there: stay open on its photos, so only they are tried again.
          setId(created._id); setItem(created); setForm(formOf(created)); setWork(created.workSteps || []); go('photos');
          toast.error(`The item is saved, but its photos are not: ${errorText(e, 'press Save changes to try again.')}`);
          return;
        }
      }
    }
    toast.success('Item added');
    if (!andDesigns) { onClose(); return; }
    setId(created._id); showItem(created); go('photos');
  }

  async function update() {
    let saved = 0;
    let stopped = '';
    // An edit that waits for the super admin has shown its own message already.
    const step = async (where, send) => {
      if (stopped) return;
      try { await send(); saved += 1; } catch (e) {
        if (e?.response?.data?.pendingApproval) return;
        stopped = where;
        toast.error(errorText(e, 'This could not be saved. Please try again.'));
      }
    };
    if (Object.keys(changed).length) {
      await step('details', () => api.put(`/api/items/update/${id}`, changed));
      if (!stopped) setItem((i) => ({ ...i, ...changed }));
    }
    if (workChanged) {
      await step('work', () => api.put(`/api/items/work-steps/${encodeURIComponent(item.Item_uuid)}`, { steps: work, wholeGroup }));
      if (!stopped) { setItem((i) => ({ ...i, workSteps: work })); setWholeGroup(false); }
    }
    if (webChanged) {
      await step('photos', () => saveItemPhotos(item.Item_uuid, web));
      if (!stopped) setSavedWeb(web);
    }
    if (stopped) { go(stopped); return; }
    if (saved) toast.success('Item saved');
    if (!designing && !addingDesigns) onClose();
  }

  async function save(andDesigns = false) {
    if (saving || uploading || !check()) return;
    setSaving(true);
    try { await (isNew ? create(andDesigns) : update()); } finally { setSaving(false); }
  }

  const openAllFields = () => (webChanged ? toast.error('Save your photo changes first.') : setAllFields(true));
  const tabs = [
    ['details', phone ? 'Details' : 'Item details'],
    ...(finished ? [['work', phone ? 'Work' : 'Work for this item']] : []),
    ...(!isNew && onWebsite ? [['photos', phone ? 'Photos' : 'Photos and designs'], ['addons', 'Add-ons']] : []),
  ];
  const shownTab = tabs.some(([k]) => k === tab) ? tab : 'details';
  const ownBar = designing && shownTab === 'photos'; // an open design has its own Close and Save
  const ready = isNew || Boolean(item);
  const groupNames = groups.map((g) => g.Item_group);
  const waitLabel = saving ? 'Saving…' : uploading ? 'Uploading photos…' : '';

  return (
    <Dialog open onClose={(_, reason) => reason === 'escapeKeyDown' && close()} fullScreen={phone} fullWidth maxWidth="md" aria-labelledby="item-window-title"
      PaperProps={{ sx: phone ? undefined : { height: 'min(720px, 92vh)' } }}>
      <DialogTitle component="div" sx={{ display: 'flex', alignItems: 'center', gap: 1, pb: 0.5 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography id="item-window-title" component="h2" variant="h6" noWrap>{isNew ? 'Add item' : item?.Item_name || 'Edit item'}</Typography>
          {!isNew && item?.Item_group ? <Typography variant="body2" color="text.secondary" noWrap>{item.Item_group}</Typography> : null}
        </Box>
        <IconButton aria-label="Close" size="small" onClick={close} disabled={saving}><CloseRoundedIcon /></IconButton>
      </DialogTitle>
      <Tabs value={shownTab} onChange={(_, v) => go(v)} variant={phone ? 'fullWidth' : 'standard'} aria-label="Parts of the item" sx={{ px: 2, borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}>
        {tabs.map(([k, label]) => <Tab key={k} value={k} label={label} id={`item-tab-${k}`} aria-controls={`item-panel-${k}`} sx={{ textTransform: 'none', minWidth: 0, px: { xs: 1, sm: 2 } }} />)}
      </Tabs>
      <DialogContent sx={{ pt: '20px !important', ...(ownBar ? { pb: 0 } : {}) }}>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {!ready && !error && <LinearProgress aria-label="Opening the item" />}
        {ready && <>
          <Panel id="details" tab={shownTab}>
            <Stack spacing={2}>
              <Stack component="form" noValidate spacing={2} onSubmit={(e) => { e.preventDefault(); if (e.target === e.currentTarget) save(); }}>
                <TextField size="small" label="Item name" required autoFocus={isNew} value={form.Item_name} onChange={set('Item_name')} error={Boolean(duplicate)}
                  helperText={duplicate ? <>&quot;{duplicate.Item_name}&quot; already exists. <Button size="small" onClick={() => { onClose(); navigate(`/reports/items?q=${encodeURIComponent(duplicate.Item_name)}`); }} sx={{ p: 0, minWidth: 0, verticalAlign: 'baseline', textTransform: 'none' }}>Open it</Button></> : undefined} />
                <TextField select size="small" label="Item group" required value={form.Item_group} onChange={chooseGroup}>
                  {form.Item_group && !groupNames.includes(form.Item_group) && <MenuItem value={form.Item_group}>{form.Item_group}</MenuItem>}
                  {groups.map((g) => <MenuItem key={g.Item_group_uuid || g.Item_group} value={g.Item_group} sx={g.parentGroup_uuid ? { pl: 4 } : undefined}>{g.Item_group}</MenuItem>)}
                </TextField>
                <FieldRow>
                  <TextField select size="small" label="Unit" value={form.unit} onChange={set('unit')}>
                    {[...new Set([form.unit, ...units])].map((u) => <MenuItem key={u} value={u}>{u}</MenuItem>)}
                  </TextField>
                  <TextField size="small" type="number" label="Sale rate" value={form.defaultSaleRate} onChange={set('defaultSaleRate')}
                    inputProps={{ min: 0, step: 'any' }} InputProps={{ startAdornment: <InputAdornment position="start">₹</InputAdornment> }} />
                </FieldRow>
                {/* Lets Enter save without showing a second button. */}
                <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
              </Stack>
              {isNew && onWebsite && !WEDDING_ITEM.test(name) && <>
                <Divider />
                <Typography variant="subtitle2">Photos for the website</Typography>
                <ItemPhotos value={web} onChange={setWeb} onBusy={setUploading} disabled={saving} />
              </>}
              {isNew ? <ItemPricesButton newItem={{ Item_name: form.Item_name, itemType }} /> : <ItemPricesButton itemId={id} />}
              {isNew && (
                <Stack direction="row" alignItems="center" useFlexGap flexWrap="wrap" gap={1.5}>
                  <FormControlLabel control={<Checkbox size="small" checked={stock.stockTracked} onChange={(e) => { const on = e.target.checked; setStock((s) => ({ ...s, stockTracked: on })); }} />} label="Keep stock of this item" />
                  {stock.stockTracked && <TextField size="small" type="number" label="Stock now" value={stock.openingStock} onChange={(e) => { const { value } = e.target; setStock((s) => ({ ...s, openingStock: value })); }} inputProps={{ min: 0, step: 'any' }} sx={{ width: 130 }} />}
                </Stack>
              )}
            </Stack>
          </Panel>

          {finished && (
            <Panel id="work" tab={shownTab}>
              <Stack spacing={1.5}>
                <WorkStepsEditor value={work} onChange={setWork} />
                {isNew && !work.length && <Typography variant="caption" color="text.secondary">Leave this empty to use the same work as the last item of the group.</Typography>}
                {!isNew && item.Item_group && <FormControlLabel label={`Same for every item in ${item.Item_group}`} control={<Checkbox size="small" checked={wholeGroup} onChange={(e) => setWholeGroup(e.target.checked)} />} />}
              </Stack>
            </Panel>
          )}

          {!isNew && onWebsite && visited.photos && (
            <Panel id="photos" tab={shownTab}>
              {!wedding && (
                <Box hidden={designing} sx={{ mb: 2.5 }}>
                  {webError ? <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => loadWeb(item.Item_uuid)}>Try again</Button>}>{webError}</Alert>
                    : web ? <ItemPhotos value={web} onChange={setWeb} onBusy={setUploading} disabled={saving} /> : <LinearProgress aria-label="Loading photos" />}
                  <Button type="button" size="small" sx={{ mt: 1, textTransform: 'none' }} onClick={openAllFields}>More website options (text, size, Google search)</Button>
                  <Divider sx={{ mt: 1.5 }} />
                </Box>
              )}
              <ItemDesignsPanel itemUuid={item.Item_uuid} section="designs" onEditing={setDesigning} onBusy={setAddingDesigns} />
            </Panel>
          )}

          {!isNew && onWebsite && visited.addons && (
            <Panel id="addons" tab={shownTab}>
              <Suspense fallback={<LinearProgress aria-label="Loading add-ons" />}><AddOnsPanel itemUuid={item.Item_uuid} itemName={item.Item_name} /></Suspense>
            </Panel>
          )}
        </>}
      </DialogContent>
      {!ownBar && <DialogActions sx={{ borderTop: '1px solid', borderColor: 'divider', px: 3, py: 1.5 }}>
        {!(phone && isNew) && <Button type="button" variant="outlined" onClick={close} disabled={saving}>{dirty ? 'Cancel' : 'Close'}</Button>}
        {isNew && onWebsite && <Button type="button" variant="outlined" disabled={Boolean(waitLabel)} onClick={() => save(true)}>Save and add designs</Button>}
        <Button type="button" variant="contained" disabled={Boolean(waitLabel) || !ready || (!isNew && !dirty)} onClick={() => save()}>{waitLabel || (isNew ? 'Save item' : 'Save changes')}</Button>
      </DialogActions>}

      <Dialog open={allFields} onClose={() => {}} fullScreen aria-label="More website options">
        <DialogContent sx={{ bgcolor: 'grey.50' }}>
          <Suspense fallback={<LinearProgress aria-label="Opening the website options" />}>
            {allFields && <WebsiteItemForm itemUuid={item.Item_uuid} onDone={() => { setAllFields(false); loadWeb(item.Item_uuid); }} />}
          </Suspense>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

ItemWindow.propTypes = { itemId: PropTypes.string, onClose: PropTypes.func.isRequired };
