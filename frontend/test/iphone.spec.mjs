import { expect, test } from '@playwright/test';
import { clocks, longInstructors, routeFixturePriorities } from './browser-fixtures.mjs';

const overview = '/semesters/fall-2026/';
const course = '/courses/fall-2026/math-161/';

test('iPhone taps a search suggestion and uses header menus and Courses filters', async ({ page }) => {
    await page.clock.setFixedTime(new Date(clocks.live));
    await page.goto(overview);
    const theme = page.locator('#theme > summary');
    const profile = page.locator('#profile > summary');
    const heading = page.getByRole('heading', { name: 'Slots so far' });
    await theme.tap();
    await expect(page.getByRole('group', { name: 'Theme' })).toBeVisible();
    await page.getByRole('button', { name: 'Dark', exact: true }).tap();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await heading.tap();
    await expect(page.locator('#theme')).not.toHaveAttribute('open', '');
    await profile.tap();
    await expect(page.locator('#profile')).toHaveAttribute('open', '');
    await heading.tap();
    await expect(page.locator('#profile')).not.toHaveAttribute('open', '');
    const search = page.getByRole('combobox', { name: 'Search courses' });
    await search.tap();
    await search.fill('MATH 161');
    await page.getByRole('option', { name: 'MATH 161', exact: true }).tap();
    await expect(page).toHaveURL(new RegExp(`${course}\\?v=[\\w-]{8}$`));
    await page.getByRole('link', { name: 'Courses', exact: true }).first().tap();
    await page.locator('.all-filters > summary').tap();
    const department = page.getByRole('combobox', { name: 'Department' });
    await department.tap();
    // The device's native select picker is outside the page.
    await department.selectOption('MATH');
    await expect(page.getByRole('heading', { name: '1 course in MATH' })).toBeVisible();
    await page.getByText('With seats', { exact: true }).tap();
    await expect(page.getByRole('checkbox', { name: 'With seats' })).toBeChecked();
});

test('iPhone course controls respond to taps', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await routeFixturePriorities(page, { forecast: true, many: true });
    await page.clock.setFixedTime(new Date(clocks.before));
    await page.addInitScript(() => localStorage.setItem('seatwatch.profile', JSON.stringify({
        year: 3, school: 'SCAI', major: 'Computer Science', undeclared: false,
    })));
    await page.goto(course);

    const verdict = page.locator('#course-register');
    for (const label of ['Why', 'How it works', 'Priority list', 'Edit slot']) {
        const control = verdict.getByRole('button', { name: label, exact: true });
        await control.tap();
        await expect(control).toHaveAttribute('aria-expanded', 'true');
        await expect(verdict.locator('.verdict-detail')).toBeVisible();
    }
    await verdict.getByRole('button', { name: 'Edit slot' }).tap();

    const sections = page.locator('#sections-by-slot');
    const at = sections.getByRole('table', { name: 'Sections by slot' });
    await expect(at.locator('tbody .section-instructors-line').first()).toHaveText('Test Instructor');
    const code = at.getByRole('rowheader', { name: '3L', exact: true });
    const id = await code.getAttribute('aria-describedby');
    const instructorLine = page.locator(`[id="${id}"]`);
    await expect(instructorLine.locator('.instructor-name')).toHaveText(longInstructors.map((name, index) =>
        index < longInstructors.length - 1 ? `${name},` : name));
    expect(await instructorLine.evaluate(line => {
        const firstRow = line.closest('tr').previousElementSibling;
        return firstRow.getBoundingClientRect().height + line.closest('tr').getBoundingClientRect().height;
    })).toBeLessThanOrEqual(90);
    const scroll = at.locator('..');
    expect(await scroll.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await at.getByRole('button', { name: 'Section' }).tap();
    await expect(at.getByRole('columnheader', { name: 'Section' })).toHaveAttribute('aria-sort', 'descending');
    await expect(instructorLine).toBeHidden();
    expect(await instructorLine.evaluate(line => line.closest('tr').previousElementSibling.querySelector('th').textContent)).toBe('3L');
    const more = at.getByRole('button', { name: /more lectures/ });
    await more.tap();
    await expect(at.getByRole('button', { name: 'Show fewer lectures' })).toHaveAttribute('aria-expanded', 'true');
    const watch = at.locator('.section-watch button').first();
    await watch.tap();
    await expect(watch).toHaveAttribute('aria-pressed', 'true');

    const every = sections.getByRole('tab', { name: 'Every slot' });
    await every.scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => window.scrollY);
    await every.tap();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
    const table = sections.getByRole('table', { name: 'Every slot' });
    await expect(table.getByRole('columnheader', { name: 'Seats', exact: true })).toHaveCount(0);
    const yours = table.locator('thead [data-you] button');
    await expect(yours).toHaveText('P2 Y3');
    await expect.poll(() => yours.evaluate(button => {
        const rect = button.getBoundingClientRect();
        const scroll = button.closest('.heat-scroll').getBoundingClientRect();
        return rect.right <= scroll.right + 1;
    })).toBe(true);
    await yours.tap();
    await expect(sections.locator('.heat-readout')).toContainText('P2 Y3:');
    await expect(table.locator('tfoot')).toContainText('Likely open');
    await table.getByRole('button', { name: 'P1 Y3', exact: true }).tap();
    await expect(sections.locator('.heat-readout')).toContainText('P1 Y3:');
    await sections.getByRole('tab', { name: 'Fall 2025' }).tap();
    await expect(sections.getByRole('table', { name: 'Fall 2025' }).locator('.section-instructors-line').first()).toBeVisible();

    const graph = page.locator('#registration-graph .chart-plot svg');
    await graph.tap();
    await expect(page.locator('#registration-graph .chart-readout')).toContainText(/P[123].*taken/);
});

test('iPhone opens last year’s priorities on demand and keeps them open after a redraw', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await routeFixturePriorities(page, { forecast: true, many: true });
    await routeFixturePriorities(page, { term: 'fall-2025', older: true });
    await page.clock.setFixedTime(new Date(clocks.before));
    await page.addInitScript(() => localStorage.setItem('seatwatch.profile', JSON.stringify({
        year: 3, school: 'SCAI', major: 'Computer Science', undeclared: false,
    })));
    await page.goto(course);
    const verdict = page.locator('#course-register');
    const priorities = verdict.getByRole('button', { name: 'Priority list', exact: true });
    await priorities.tap();
    const lastYear = verdict.locator('.prior-priority-list');
    const comparison = lastYear.getByRole('table', { name: 'Priority changes for MATH 161' });
    await expect(lastYear.locator('summary')).toHaveText('Fall 2025 priorities');
    await expect(lastYear).not.toHaveAttribute('open', '');
    await expect(comparison).toHaveCount(0);
    await expect(verdict.getByRole('table', { name: 'Priority list for MATH 161' }).getByText('P2')).toBeVisible();

    await lastYear.locator('summary').tap();
    await expect(comparison.getByRole('cell', { name: 'Changed from P1 to P2' })).toBeVisible();
    // Grey text is unreadable on the yellow cell, so the old priority takes the cell's own colour.
    const [cellColor, oldColor] = await comparison.locator('td.highlight').evaluate(cell =>
        [cell, cell.querySelector('.meta')].map(node => getComputedStyle(node).color));
    expect(oldColor).toBe(cellColor);
    await verdict.getByRole('button', { name: 'Edit slot' }).tap();
    await verdict.getByRole('button', { name: 'P1', exact: true }).tap();
    await priorities.tap();
    await expect(lastYear).toHaveAttribute('open', '');
    await expect(comparison).toBeVisible();

    await page.clock.setFixedTime(new Date(clocks.ended));
    await page.reload();
    await page.locator('#course-register > summary').tap();
    await expect(lastYear).not.toHaveAttribute('open', '');
    await lastYear.locator('summary').tap();
    await expect(comparison).toBeVisible();
});

test('iPhone closes header menus and Import on an outside tap', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('courseBookmarks', '["MATH 161"]'));
    await page.goto(overview);
    const panel = name => page.locator('details').filter({ has: page.locator('summary', { hasText: name }) });
    for (const name of ['Profile', 'Theme', 'Fall 2026', 'Import in Telegram']) {
        const open = panel(name);
        await open.locator('summary').tap();
        await expect(open).toHaveAttribute('open', '');
        if (name !== 'Import in Telegram') {
            expect(await open.locator('.profile-body').evaluate(body => body.getAnimations().length)).toBe(0);
        }
        await page.locator('h1, h2').first().tap({ force: true });
        await expect(open).not.toHaveAttribute('open', '');
        await expect(open.locator('.profile-body')).toBeHidden();
    }
});
