import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const { clocks, semester } = JSON.parse(
    readFileSync(new URL('../../output/generated-site-smoke/states.json', import.meta.url), 'utf8'),
);

async function expectReducedMotion(page) {
    const motion = await page.evaluate(() => ({
        animations: document.getAnimations().length,
        timedElements: [...document.querySelectorAll('*')].filter(element => {
            const style = getComputedStyle(element);
            return style.transitionDuration !== '0s' || style.animationDuration !== '0s';
        }).length,
    }));
    expect(motion).toEqual({ animations: 0, timedElements: 0 });
}

test.describe('Overview and Courses reduced motion', () => {
    test.use({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });

    test('Overview department disclosure has no motion', async ({ page }) => {
        await page.clock.setFixedTime(new Date(clocks.live));
        await page.goto(`/semesters/${semester}/`);
        await page.locator('.dept-detail > summary').click();
        await expect(page.getByRole('table', { name: 'Department activity' })).toBeVisible();
        await expectReducedMotion(page);
    });

    test('Courses disclosure and filter have no motion', async ({ page }) => {
        await page.clock.setFixedTime(new Date(clocks.live));
        await page.goto(`/semesters/${semester}/courses/`);
        await page.locator('.all-filters > summary').click();
        await expectReducedMotion(page);
        await page.getByRole('checkbox', { name: 'With seats' }).check();
        await expect(page).toHaveURL(/seats=1/);
        await expectReducedMotion(page);
    });
});
