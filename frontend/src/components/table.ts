import '../ui/components.css';

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
let nextTableId = 0;

function identify(element: HTMLElement, prefix: string) {
    if (!element.id) {
        let id: string;
        do id = `${prefix}-${++nextTableId}`;
        while (document.getElementById(id));
        element.id = id;
    }
    return element.id;
}

/**
 * Wrap a `.t` table (which must have a `<caption>`) in a keyboard-scrollable
 * region named by that caption, so wide tables scroll inside the page.
 */
export function wrapTable(table: HTMLTableElement) {
    const wrapper = document.createElement('div');
    wrapper.className = 'table-wrap';
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-labelledby', identify(table.caption, 'seatwatch-caption'));
    table.classList.add('t');
    table.replaceWith(wrapper);
    wrapper.append(table);
    return wrapper;
}

// Mark sortable column headers with data-type="text" or "number" before enhancing.
// Formatted numbers and timestamps use raw numeric data-value on their cells.
export function enableTableSort(
    table: HTMLTableElement, onSort?: (header: HTMLTableCellElement, direction: string) => void,
) {
    const headers = table.tHead.querySelectorAll<HTMLTableCellElement>('th[data-type]');
    const tableId = identify(table, 'seatwatch-table');

    function sortBy(button: HTMLButtonElement) {
        const header = button.closest('th');
        const current = header.getAttribute('aria-sort');
        const direction = current === 'ascending' ? 'descending' : current === 'descending' ? 'ascending'
            : header.dataset.sortDirection ?? 'ascending';
        for (const other of headers) other.setAttribute('aria-sort', 'none');
        header.setAttribute('aria-sort', direction);
        if (onSort) {
            onSort(header, direction);
            return;
        }
        const factor = direction === 'ascending' ? 1 : -1;
        const numeric = header.dataset.type === 'number';
        let count = 0;
        for (const body of table.tBodies) {
            const rows = Array.from(body.rows).filter(row => !row.hasAttribute('data-sort-fixed')).map(row => {
                const cell = row.cells[header.cellIndex];
                const value = cell?.dataset.value ?? cell?.textContent.trim() ?? '';
                return { row, value };
            });
            const after = rows.at(-1)?.row.nextElementSibling ?? null;
            rows.sort((a, b) => {
                if (numeric && (!a.value || !b.value)) return Number(!a.value) - Number(!b.value);
                return factor * (numeric ? Number(a.value) - Number(b.value) : collator.compare(a.value, b.value));
            });

            for (const { row } of rows) {
                if (typeof body.moveBefore === 'function') body.moveBefore(row, after);
                else body.insertBefore(row, after);
            }
            count += rows.length;
        }
        const status = table.ownerDocument.getElementById('status');
        if (status) {
            status.textContent = `Sorted by ${header.dataset.sortLabel ?? button.textContent.trim()}, ${direction}, ${count} rows`;
        }
    }

    table.addEventListener('command', event => {
        const { command, source } = event as CommandEvent;
        if (command === '--sort' && source instanceof HTMLButtonElement && source.closest('table') === table) {
            sortBy(source);
        }
    });
    for (const header of headers) {
        if (!header.hasAttribute('aria-sort')) header.setAttribute('aria-sort', 'none');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'thb';
        button.setAttribute('commandfor', tableId);
        button.setAttribute('command', '--sort');
        button.setAttribute('aria-description', 'Sortable');
        const arrow = document.createElement('span');
        arrow.className = 'sort-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.className = 'sort-label';
        label.append(...header.childNodes);
        button.append(label, arrow);
        header.append(button);
        if (!('commandForElement' in HTMLButtonElement.prototype)) {
            button.addEventListener('click', () => sortBy(button));
        }
    }
}
