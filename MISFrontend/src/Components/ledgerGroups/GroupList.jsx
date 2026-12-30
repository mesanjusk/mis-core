import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Alert, Box, Button, Chip, LinearProgress, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TableSortLabel, TextField, Typography } from '@mui/material';
import EmptyState from '../EmptyState';
import { fetchGroupList } from '../../services/ledgerGroupService';
import { errorText } from '../../utils/orderNo';
import { label } from './groupModel';

const COLUMNS = [
  ['group_code', 'Group Code'], ['group_name', 'Group Name'], ['alias', 'Alias'], [null, 'Parent Group'], ['account_nature', 'Account Nature'],
  ['normal_balance', 'Normal Balance'], ['financial_statement', 'Financial Statement'], [null, 'Group Type'], ['is_active', 'Status'],
];
const NONE = { parent_group_id: '', account_nature: '', financial_statement: '', group_type: '', origin: '', is_active: '' };

// The actions stay in view when the table is wider than the screen.
const STAY = { position: 'sticky', right: 0, bgcolor: 'background.paper', whiteSpace: 'nowrap' };

export default function GroupList({ rows: all, search, version, actions }) {
  const [filters, setFilters] = useState(NONE);
  const [sort, setSort] = useState({ sort_by: 'group_code', sort_order: 'asc' });
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(50);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0);
  useEffect(() => { setPage(0); }, [search]);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const params = Object.fromEntries(Object.entries({ ...filters, ...sort, search: search.trim(), page: page + 1, limit }).filter(([, v]) => v !== ''));
        const res = await fetchGroupList(params);
        if (live) { setData(res.data); setError(''); }
      } catch (e) { if (live) setError(errorText(e, 'The groups could not be loaded.')); }
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [filters, sort, search, page, limit, version, again]);

  const filter = (key, text, options) => (
    <TextField size="small" select label={text} value={filters[key]} onChange={(e) => { setFilters((f) => ({ ...f, [key]: e.target.value })); setPage(0); }} sx={{ minWidth: 150 }}>
      <MenuItem value="">All</MenuItem>
      {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
    </TextField>
  );
  const names = (...values) => values.map((v) => [v, label(v)]);

  return (
    <Stack spacing={1.5}>
      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(6, 1fr)' } }}>
        {filter('parent_group_id', 'Under Group', all.filter((r) => r.child_count).map((r) => [r.id, r.path]))}
        {filter('account_nature', 'Account Nature', names('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'))}
        {filter('financial_statement', 'Financial Statement', names('BALANCE_SHEET', 'PROFIT_AND_LOSS'))}
        {filter('group_type', 'Level', [['primary', 'Primary groups'], ['subgroup', 'Subgroups']])}
        {filter('origin', 'Group Type', [['system', 'System'], ['custom', 'Custom']])}
        {filter('is_active', 'Status', [['true', 'Active'], ['false', 'Inactive']])}
      </Box>
      {error && <Alert severity="error" action={<Button size="small" onClick={() => setAgain((n) => n + 1)}>Try again</Button>}>{error}</Alert>}
      {!data && !error && <LinearProgress />}
      {data && !data.result.length && <EmptyState message="No group matches." />}
      {data && data.result.length > 0 && (
        <Paper variant="outlined" sx={{ borderRadius: 2, overflowX: 'auto' }}>
          <Table size="small">
            <TableHead><TableRow>
              {COLUMNS.map(([key, text]) => (
                <TableCell key={text} sortDirection={sort.sort_by === key ? sort.sort_order : false}>
                  {key ? <TableSortLabel active={sort.sort_by === key} direction={sort.sort_by === key ? sort.sort_order : 'asc'}
                    onClick={() => setSort((s) => ({ sort_by: key, sort_order: s.sort_by === key && s.sort_order === 'asc' ? 'desc' : 'asc' }))}>{text}</TableSortLabel> : text}
                </TableCell>
              ))}
              <TableCell align="right" sx={STAY}>Actions</TableCell>
            </TableRow></TableHead>
            <TableBody>{data.result.map((r) => (
              <TableRow key={r.id} hover>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.group_code}</TableCell>
                <TableCell><Typography variant="body2" fontWeight={600}>{r.group_name}</Typography></TableCell>
                <TableCell>{r.alias}</TableCell>
                <TableCell>{r.parent_group_name || 'Primary'}</TableCell>
                <TableCell>{label(r.account_nature)}</TableCell>
                <TableCell>{label(r.normal_balance)}</TableCell>
                <TableCell>{label(r.financial_statement)}</TableCell>
                <TableCell>{r.is_system_defined ? 'System' : 'Custom'}</TableCell>
                <TableCell><Chip size="small" variant="outlined" color={r.is_active ? 'success' : 'default'} label={r.is_active ? 'Active' : 'Inactive'} /></TableCell>
                <TableCell align="right" sx={STAY}>{actions(r)}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
          <TablePagination component="div" count={data.pagination.total} page={Math.min(page, Math.max(0, data.pagination.pages - 1))} onPageChange={(_, p) => setPage(p)}
            rowsPerPage={limit} rowsPerPageOptions={[25, 50, 100]} onRowsPerPageChange={(e) => { setLimit(Number(e.target.value)); setPage(0); }} />
        </Paper>
      )}
    </Stack>
  );
}
GroupList.propTypes = { rows: PropTypes.array.isRequired, search: PropTypes.string.isRequired, version: PropTypes.number.isRequired, actions: PropTypes.func.isRequired };
