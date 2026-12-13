import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '../..');

describe('repository OSS hygiene (SEC-18)', () => {
    it('does not keep tracked scratch tests or bundled agent skills', () => {
        assert.equal(fs.existsSync(path.join(REPO_ROOT, 'backend/tests/tmp-settle.test.ts')), false);
        assert.equal(fs.existsSync(path.join(REPO_ROOT, 'mobile/.agents')), false);
    });

    it('protects all .env variants except .env.example in .gitignore', () => {
        const rootIgnore = fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8');
        assert.match(rootIgnore, /^\.env\.\*$/m);
        assert.match(rootIgnore, /^!\.env\.example$/m);

        const mobileIgnore = fs.readFileSync(path.join(REPO_ROOT, 'mobile/.gitignore'), 'utf8');
        assert.match(mobileIgnore, /^\.env$/m);
        assert.match(mobileIgnore, /^\.env\.\*$/m);
        assert.match(mobileIgnore, /^\.agents\/$/m);
    });

    it('contains no personal email/author test PII in backend test files', () => {
        const forbiddenPattern = new RegExp(['sub', 'in'].join(''), 'i');
        const testFiles = fs.readdirSync(path.join(REPO_ROOT, 'backend/tests')).filter((f) => f.endsWith('.ts'));
        for (const file of testFiles) {
            const content = fs.readFileSync(path.join(REPO_ROOT, 'backend/tests', file), 'utf8');
            assert.equal(forbiddenPattern.test(content), false, `Found personal identifier in backend/tests/${file}`);
        }
    });

    it('keeps README free of broken relative links and inaccurate single-user / local-only claims', () => {
        const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
        assert.equal(readme.includes('single-user by design'), false);
        assert.equal(readme.includes('docs/screenshots/'), false);
        assert.equal(readme.includes('AGENT.md'), false);
        assert.equal(readme.includes('CHANGELOG.md'), false);
        assert.equal(readme.includes('.mlai/CONVENTIONS.md'), false);
        assert.equal(readme.includes('ALLOW_SIGNUP'), true);
        assert.equal(readme.includes('ENCRYPTION_KEY'), true);

        const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;
        for (const match of readme.matchAll(linkPattern)) {
            const target = match[1].split('#')[0].trim();
            if (!target || /^https?:\/\//i.test(target) || /^mailto:/i.test(target)) continue;
            assert.equal(
                fs.existsSync(path.join(REPO_ROOT, target)),
                true,
                `Broken relative link in README.md: ${target}`,
            );
        }
    });
});
