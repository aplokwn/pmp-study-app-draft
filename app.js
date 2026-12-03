// Dynamic Markdown-Driven Study App

class StudyApp {
    constructor() {
        this.concepts = [];
        this.topics = [];
        this.weakPoints = new Set(); // Stores normalized term keys so edits to note.md stay synced
        this.activeDeck = [];
        this.currentIndex = 0;
        this.stats = { correct: 0, skipped: 0, total: 0 };

        this.currentMode = 'matcher';
        this.practiceScope = 'all'; // 'all' or 'weak-points'
        this.selectedTopic = 'all';
        this.quizDirection = 'term-to-def';
        this.deckSize = '15';
        this.answered = false;

        this.init();
    }

    async init() {
        this.loadWeakPoints();
        this.setupEventListeners();
        await this.loadMarkdownFromRepo();
    }

    normalizeKey(term) {
        return term.toLowerCase().replace(/\s+/g, ' ').trim();
    }

    async loadMarkdownFromRepo() {
        try {
            const response = await fetch('data/note.md', { cache: 'no-cache' });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const markdown = await response.text();
            this.ingestMarkdown(markdown, 'data/note.md');
        } catch (err) {
            console.warn('Automatic fetch blocked or failed:', err);
            // Check if user previously loaded a local markdown copy in this browser session
            const cachedMd = sessionStorage.getItem('cachedStudyMarkdown');
            const cachedName = sessionStorage.getItem('cachedStudyFilename');
            if (cachedMd) {
                this.ingestMarkdown(cachedMd, cachedName || 'note.md (cached)');
            } else {
                this.showLoadFallbackBanner(true);
            }
        }
    }

    handleFileUpload(file) {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            const markdown = e.target.result;
            try {
                sessionStorage.setItem('cachedStudyMarkdown', markdown);
                sessionStorage.setItem('cachedStudyFilename', file.name);
            } catch (_) {
                // Ignore sessionStorage quota limits on very large files
            }
            this.ingestMarkdown(markdown, file.name);
        };
        reader.readAsText(file);
    }

    ingestMarkdown(markdown, sourceLabel) {
        const { title, concepts, topics } = this.parseMarkdownDocument(markdown);
        this.concepts = concepts;
        this.topics = topics;

        if (title) {
            document.getElementById('docTitle').textContent = `📚 ${title}`;
        }
        document.getElementById('docStats').textContent =
            `${concepts.length} concepts extracted from ${sourceLabel} across ${topics.length} sections`;

        this.showLoadFallbackBanner(concepts.length === 0);
        this.populateTopicSelectors();
        this.updateBadges();
        this.buildDeckAndStart();
        this.displayBrowse();
        this.displayWeakPoints();
    }

    showLoadFallbackBanner(show) {
        document.getElementById('loadErrorBanner').style.display = show ? 'block' : 'none';
        document.getElementById('matcherCardArea').style.display = show ? 'none' : 'block';
    }

    // Cleans Markdown & LaTeX formatting for crisp study cards
    cleanText(raw) {
        if (!raw) return '';
        let text = raw
            .replace(/\$\$(.*?)\$\$/g, ' $1 ')
            .replace(/\$([^$]+)\$/g, '$1')
            .replace(/\\text(?:bf)?\{([^}]*)\}/g, '$1')
            .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1 / $2)')
            .replace(/\\(?:longrightarrow|rightarrow|Longrightarrow)/g, '→')
            .replace(/\\supset/g, '⊃')
            .replace(/\\times/g, '×')
            .replace(/\\pm/g, '±')
            .replace(/\\%/g, '%')
            .replace(/\\\$/g, '$')
            .replace(/\*\*([^*]+)\*\*/g, '$1')
            .replace(/\*([^*]+)\*/g, '$1')
            .replace(/`([^`]+)`/g, '$1')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/\s+/g, ' ')
            .trim();
        return text;
    }

    parseMarkdownDocument(markdown) {
        const lines = markdown.replace(/\r\n/g, '\n').split('\n');
        let docTitle = '';
        let currentH2 = '';
        let currentH3 = '';

        const concepts = [];
        const topicSet = new Set();
        const seenKeys = new Map(); // normalizedKey -> index in concepts

        const skipH2Sections = new Set([
            'contents',
            'introduction',
            'a final note'
        ]);

        const ignorePromptPhrases = new Set([
            'what should you do?',
            'what should you do first / do next?',
            'what should have been done?',
            'what should you not do?',
            'remember',
            'we value',
            'outcomes',
            'outcome',
            'cycle',
            'steps (1-indexed convention)'
        ]);

        const getTopicLabel = () => {
            if (currentH2 && currentH3) return `${currentH2} › ${currentH3}`;
            return currentH2 || currentH3 || 'General';
        };

        const addConcept = (rawTerm, rawDef, topicOverride = null) => {
            const term = this.cleanText(rawTerm).replace(/[:=–—-]+$/, '').trim();
            const definition = this.cleanText(rawDef);
            if (!term || !definition) return;
            if (term.length < 2 || term.length > 90) return;
            if (definition.length < 10) return;
            if (ignorePromptPhrases.has(term.toLowerCase())) return;

            const topic = topicOverride || getTopicLabel();
            let key = this.normalizeKey(term);

            // Disambiguate identical terms with different definitions across sections
            if (seenKeys.has(key)) {
                const existing = concepts[seenKeys.get(key)];
                if (existing.definition.toLowerCase() === definition.toLowerCase()) return;
                const shortContext = currentH3 || currentH2;
                if (shortContext && !term.toLowerCase().includes(shortContext.toLowerCase())) {
                    const contextualTerm = `${term} (${shortContext})`;
                    key = this.normalizeKey(contextualTerm);
                    if (seenKeys.has(key)) return;
                    seenKeys.set(key, concepts.length);
                    topicSet.add(topic);
                    concepts.push({ id: concepts.length, key, term: contextualTerm, definition, topic });
                    return;
                }
                return;
            }

            seenKeys.set(key, concepts.length);
            topicSet.add(topic);
            concepts.push({ id: concepts.length, key, term, definition, topic });
        };

        // Ignore any stray text before the first # Heading
        let started = false;
        let i = 0;

        while (i < lines.length) {
            const rawLine = lines[i];
            const trimmed = rawLine.trim();

            if (!started) {
                if (trimmed.startsWith('# ')) {
                    started = true;
                    docTitle = this.cleanText(trimmed.replace(/^#\s+/, ''));
                    i++;
                    continue;
                }
                i++;
                continue;
            }

            // Track Headings
            const hMatch = trimmed.match(/^(#{1,4})\s+(.+)/);
            if (hMatch) {
                const level = hMatch[1].length;
                const headingText = this.cleanText(hMatch[2]);
                if (level === 1 && !docTitle) docTitle = headingText;
                if (level === 2) {
                    currentH2 = headingText;
                    currentH3 = '';
                } else if (level === 3) {
                    currentH3 = headingText;
                }
                i++;
                continue;
            }

            // Skip non-study narrative sections
            if (skipH2Sections.has(currentH2.toLowerCase())) {
                i++;
                continue;
            }

            // 1. Parse Markdown Tables
            if (trimmed.startsWith('|')) {
                const tableLines = [];
                while (i < lines.length && lines[i].trim().startsWith('|')) {
                    tableLines.push(lines[i].trim());
                    i++;
                }
                this.parseTableBlock(tableLines, addConcept, currentH3 || currentH2);
                continue;
            }

            // 2. Parse Bold Term Definitions (Single-line + Multi-line Indented Sub-bullets + Formulas)
            // Matches: "* **Term:** Def", "1. **Term**: Def", "* **Term** *(note)*: Def", "* **Term** = Def"
            const indent = rawLine.match(/^\s*/)[0].length;
            const termMatch = trimmed.match(
                /^(?:[-*+]|\d+\.)?\s*\*\*([^*]+?)\*\*(?:\s*\*\([^)]+\)\*)?\s*(?::|\s=)\s*(.*)$/
            ) || trimmed.match(
                /^(?:[-*+]|\d+\.)?\s*\*\*([^*]+?)(?::|=)\*\*\s*(.*)$/
            );

            if (termMatch) {
                const rawTerm = termMatch[1];
                let inlineDef = termMatch[2] || '';
                const subItems = [];
                const subConcepts = [];

                let j = i + 1;
                while (j < lines.length) {
                    const nextRaw = lines[j];
                    const nextTrim = nextRaw.trim();
                    if (!nextTrim) break;

                    const nextIndent = nextRaw.match(/^\s*/)[0].length;

                    // Capture display LaTeX formula directly beneath a bullet (e.g. CPI, SPI, CV, SV)
                    if (nextTrim.startsWith('$$') && nextTrim.endsWith('$$')) {
                        subItems.push(`Formula: ${nextTrim}`);
                        j++;
                        continue;
                    }

                    // Capture more-indented child bullets/numbered steps
                    if (nextIndent > indent && /^(?:[-*+]|\d+\.)\s+/.test(nextTrim)) {
                        const childContent = nextTrim.replace(/^(?:[-*+]|\d+\.)\s+/, '');
                        subItems.push(childContent);

                        // Also check if child bullet is a self-contained sub-concept
                        const childTermMatch = childContent.match(/^\*\*([^*]+?)(?::\*\*|\*\*:)\s*(.+)$/);
                        if (childTermMatch) {
                            subConcepts.push({
                                subTerm: childTermMatch[1],
                                subDef: childTermMatch[2]
                            });
                        }
                        j++;
                        continue;
                    }
                    break;
                }

                // Combine inline definition with sub-bullets if needed
                let fullDef = inlineDef;
                if (subItems.length > 0) {
                    const cleanedSubs = subItems.map(s => this.cleanText(s)).filter(Boolean);
                    if (!fullDef || fullDef.endsWith(':') || fullDef.toLowerCase().endsWith('includes')) {
                        fullDef = fullDef
                            ? `${fullDef.replace(/:$/, '')}: ${cleanedSubs.join(' • ')}`
                            : cleanedSubs.join(' • ');
                    } else if (subItems.some(s => s.startsWith('Formula:'))) {
                        fullDef = `${fullDef} (${cleanedSubs.join(' ')})`;
                    }
                }

                addConcept(rawTerm, fullDef);

                // Register meaningful standalone sub-concepts (e.g., Ambiguity, Theory X, Ishikawa Diagrams)
                subConcepts.forEach(({ subTerm, subDef }) => {
                    const cleanSubDef = this.cleanText(subDef);
                    if (cleanSubDef.length >= 25) {
                        const wordCount = this.cleanText(subTerm).split(' ').length;
                        const finalSubTerm = wordCount === 1 && !inlineDef
                            ? `${this.cleanText(rawTerm).replace(/:$/, '')}: ${subTerm}`
                            : subTerm;
                        addConcept(finalSubTerm, subDef);
                    }
                });

                i = j;
                continue;
            }

            i++;
        }

        return {
            title: docTitle,
            concepts,
            topics: Array.from(topicSet)
        };
    }

    parseTableBlock(tableLines, addConcept, sectionName) {
        if (tableLines.length < 3) return;

        const splitRow = (line) =>
            line.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

        const headers = splitRow(tableLines[0]).map(h => this.cleanText(h));
        const sepCells = splitRow(tableLines[1]);
        if (!sepCells.every(c => /^:?-{2,}:?$/.test(c))) return;

        const dataRows = tableLines.slice(2).map(splitRow);
        if (dataRows.length === 0) return;

        const h0 = headers[0].toLowerCase();

        // Skip example / sample matrix tables that aren't concept definitions
        const ignoredFirstHeaders = [
            'name', 'stakeholders', 'req # (unique id)', 'defects',
            'early start (es)', 'criticality \\ team size (± 20%)'
        ];
        if (ignoredFirstHeaders.includes(h0)) return;

        // Case 1: Single-row horizontal comparison table (e.g., Push vs Pull, Grade vs Quality, Logs, Reserves)
        if (dataRows.length === 1 && headers.length >= 2) {
            const row = dataRows[0];
            row.forEach((cell, idx) => {
                if (headers[idx] && cell && this.cleanText(cell).length >= 15) {
                    const cleanHeader = headers[idx].replace(/^\d+\.\s*/, '');
                    addConcept(cleanHeader, cell);
                }
            });
            return;
        }

        // Case 2: 2-Column Term | Description table
        if (headers.length === 2) {
            dataRows.forEach(row => {
                if (row.length >= 2 && row[0] && row[1]) {
                    addConcept(row[0], row[1]);
                }
            });
            return;
        }

        // Case 3: 4-Column Paired Risk Response Table (Threats | Description | Opportunities | Description)
        if (
            headers.length === 4 &&
            headers[1].toLowerCase() === 'description' &&
            headers[3].toLowerCase() === 'description'
        ) {
            dataRows.forEach(row => {
                if (row[0] && row[1]) addConcept(`${this.cleanText(row[0])} (Threat Response)`, row[1]);
                if (row[2] && row[3]) addConcept(`${this.cleanText(row[2])} (Opportunity Response)`, row[3]);
            });
            return;
        }

        // Case 4: Structured Multi-Column Tables (Development Approaches, PMO Types, Process Groups, PDM, Org Structures)
        dataRows.forEach(row => {
            if (row.length < 3) return;

            // Process Group tables: | # | Focus Area | Process Group | Main Output |
            if (h0 === '#' && headers[1]?.toLowerCase() === 'focus area') {
                const focusArea = this.cleanText(row[1]);
                const procGroup = this.cleanText(row[2]);
                const mainOutput = this.cleanText(row[3]);
                if (focusArea && mainOutput) {
                    addConcept(focusArea, `Process Group: ${procGroup} • Main Output: ${mainOutput}`);
                }
                return;
            }

            // Ranked Org Structure table: | Rank | Structure Type | Authority | Budget |
            if (h0 === 'rank' && headers[1]) {
                const structName = `${this.cleanText(row[1])} Structure`;
                const details = headers.slice(2)
                    .map((h, idx) => row[idx + 2] ? `${h}: ${this.cleanText(row[idx + 2])}` : '')
                    .filter(Boolean)
                    .join(' • ');
                addConcept(structName, details);
                return;
            }

            // General Multi-Column table (Approach, PMO Type, PDM Relationship)
            const rawPrimary = this.cleanText(row[0]);
            if (!rawPrimary) return;

            let termLabel = rawPrimary;
            if (h0 === 'pmo type' && !rawPrimary.toLowerCase().includes('pmo')) {
                termLabel = `${rawPrimary} PMO`;
            } else if (h0 === 'approach' && !rawPrimary.toLowerCase().includes('approach')) {
                termLabel = `${rawPrimary} Approach`;
            }

            const parts = [];
            for (let c = 1; c < headers.length; c++) {
                const val = this.cleanText(row[c]);
                const colName = headers[c];
                if (!val || colName.toLowerCase() === 'visual logic') continue;
                if (colName.toLowerCase().includes('description') || colName.toLowerCase().includes('characteristics')) {
                    parts.push(val);
                } else {
                    parts.push(`${colName}: ${val}`);
                }
            }

            if (parts.length > 0) {
                addConcept(termLabel, parts.join(' • '));
            }
        });
    }

    populateTopicSelectors() {
        const matcherSelect = document.getElementById('matcherTopicSelect');
        const browseSelect = document.getElementById('browseTopicSelect');

        const optionsHtml = [
            `<option value="all">All Topics (${this.concepts.length})</option>`,
            ...this.topics.map(topic => {
                const count = this.concepts.filter(c => c.topic === topic).length;
                return `<option value="${this.escapeHtml(topic)}">${this.escapeHtml(topic)} (${count})</option>`;
            })
        ].join('');

        matcherSelect.innerHTML = optionsHtml;
        browseSelect.innerHTML = optionsHtml;
    }

    escapeHtml(str) {
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    setupEventListeners() {
        // Navigation Tabs
        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.addEventListener('click', () => this.switchMode(btn.dataset.mode));
        });

        // Local Markdown file uploaders
        document.getElementById('mdFileInput').addEventListener('change', (e) => {
            this.handleFileUpload(e.target.files[0]);
        });
        document.getElementById('bannerFileInput').addEventListener('change', (e) => {
            this.handleFileUpload(e.target.files[0]);
        });

        // Matcher Toolbar Filters
        document.getElementById('matcherTopicSelect').addEventListener('change', (e) => {
            this.selectedTopic = e.target.value;
            this.practiceScope = 'all';
            this.buildDeckAndStart();
        });

        document.getElementById('quizDirectionSelect').addEventListener('change', (e) => {
            this.quizDirection = e.target.value;
            this.displayConcept();
        });

        document.getElementById('deckSizeSelect').addEventListener('change', (e) => {
            this.deckSize = e.target.value;
            this.buildDeckAndStart();
        });

        document.getElementById('exitWeakPracticeBtn').addEventListener('click', () => {
            this.practiceScope = 'all';
            this.buildDeckAndStart();
        });

        // Matcher Action Controls
        document.getElementById('skipBtn').addEventListener('click', () => this.skip());
        document.getElementById('showAnswerBtn').addEventListener('click', () => this.showAnswer());
        document.getElementById('nextBtn').addEventListener('click', () => this.nextConcept());

        document.getElementById('matcherMarkBtn').addEventListener('click', () => {
            const current = this.activeDeck[this.currentIndex];
            if (current) {
                this.toggleWeakPoint(current.key);
                this.updateMatcherMarkBtn(current.key);
            }
        });

        // Weak Points Controls
        document.getElementById('clearWeakPointsBtn').addEventListener('click', () => this.clearAllWeakPoints());
        document.getElementById('practiceWeakPointsBtn').addEventListener('click', () => this.practiceWeakPoints());

        // Browse Controls
        document.getElementById('searchInput').addEventListener('input', () => this.displayBrowse());
        document.getElementById('browseTopicSelect').addEventListener('change', () => this.displayBrowse());
    }

    switchMode(mode) {
        this.currentMode = mode;

        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.mode === mode);
        });

        document.querySelectorAll('.mode-section').forEach(sec => sec.classList.remove('active'));

        const modeMap = {
            'matcher': 'matcher-mode',
            'weak-points': 'weak-points-mode',
            'browse': 'browse-mode'
        };
        document.getElementById(modeMap[mode]).classList.add('active');

        if (mode === 'weak-points') this.displayWeakPoints();
        if (mode === 'browse') this.displayBrowse();
    }

    shuffle(array) {
        const copy = [...array];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    buildDeckAndStart() {
        if (this.concepts.length === 0) return;

        let pool = [];
        if (this.practiceScope === 'weak-points') {
            pool = this.concepts.filter(c => this.weakPoints.has(c.key));
            if (pool.length === 0) {
                this.practiceScope = 'all';
            }
        }

        if (this.practiceScope === 'all') {
            pool = this.selectedTopic === 'all'
                ? this.concepts
                : this.concepts.filter(c => c.topic === this.selectedTopic);
        }

        let shuffled = this.shuffle(pool);
        if (this.deckSize !== 'all' && this.practiceScope !== 'weak-points') {
            const limit = parseInt(this.deckSize, 10);
            shuffled = shuffled.slice(0, limit);
        }

        this.activeDeck = shuffled;
        this.currentIndex = 0;
        this.stats = { correct: 0, skipped: 0, total: 0 };

        // Update mode pill UI
        const badge = document.getElementById('activePracticeBadge');
        const exitBtn = document.getElementById('exitWeakPracticeBtn');
        if (this.practiceScope === 'weak-points') {
            badge.textContent = `⭐ Weak Points Review (${this.activeDeck.length})`;
            badge.classList.add('weak-active');
            exitBtn.style.display = 'inline';
        } else {
            badge.textContent = this.selectedTopic === 'all' ? 'All Topics' : this.selectedTopic;
            badge.classList.remove('weak-active');
            exitBtn.style.display = 'none';
        }

        this.updateStats();
        this.displayConcept();
    }

    updateMatcherMarkBtn(conceptKey) {
        const btn = document.getElementById('matcherMarkBtn');
        const isMarked = this.weakPoints.has(conceptKey);
        btn.classList.toggle('marked', isMarked);
        btn.textContent = isMarked ? '⭐ Weak Point' : '☆ Mark Weak';
    }

    displayConcept() {
        if (this.activeDeck.length === 0) return;

        if (this.currentIndex >= this.activeDeck.length) {
            this.showSessionResults();
            return;
        }

        const concept = this.activeDeck[this.currentIndex];
        this.answered = false;

        const isTermToDef = this.quizDirection === 'term-to-def';
        const promptEl = document.getElementById('conceptPrompt');
        promptEl.textContent = isTermToDef ? concept.term : concept.definition;
        promptEl.classList.toggle('prompt-definition', !isTermToDef);

        document.getElementById('conceptTopicTag').textContent = concept.topic;
        this.updateMatcherMarkBtn(concept.key);

        const options = this.generateSmartOptions(concept, isTermToDef);
        this.renderOptions(options, concept, isTermToDef);

        document.getElementById('currentIndex').textContent = this.currentIndex + 1;
        document.getElementById('totalCount').textContent = this.activeDeck.length;
        const pct = ((this.currentIndex + 1) / this.activeDeck.length) * 100;
        document.getElementById('progressFill').style.width = `${pct}%`;

        const feedback = document.getElementById('matcherFeedback');
        feedback.className = 'matcher-feedback';
        feedback.textContent = '';

        document.getElementById('skipBtn').style.display = 'inline-block';
        document.getElementById('showAnswerBtn').style.display = 'inline-block';
        document.getElementById('nextBtn').style.display = 'none';
    }

    // Prioritizes distractors from the SAME section so definitions are genuinely tested
    generateSmartOptions(targetConcept, isTermToDef) {
        const getVal = (c) => isTermToDef ? c.definition : c.term;
        const correctVal = getVal(targetConcept);

        const sameTopicPool = this.shuffle(
            this.concepts.filter(c => c.key !== targetConcept.key && c.topic === targetConcept.topic)
        );
        const otherPool = this.shuffle(
            this.concepts.filter(c => c.key !== targetConcept.key && c.topic !== targetConcept.topic)
        );

        const combinedCandidates = [...sameTopicPool, ...otherPool];
        const chosen = [correctVal];
        const usedLower = new Set([correctVal.toLowerCase()]);

        for (const cand of combinedCandidates) {
            if (chosen.length >= 4) break;
            const val = getVal(cand);
            if (!usedLower.has(val.toLowerCase())) {
                usedLower.add(val.toLowerCase());
                chosen.push(val);
            }
        }

        return this.shuffle(chosen);
    }

    renderOptions(options, concept, isTermToDef) {
        const container = document.getElementById('matcherOptions');
        container.innerHTML = '';
        const correctAnswer = isTermToDef ? concept.definition : concept.term;

        options.forEach(optionText => {
            const btn = document.createElement('button');
            btn.className = 'option-btn';
            btn.textContent = optionText;
            btn.addEventListener('click', () => this.selectOption(optionText, correctAnswer, concept, btn));
            container.appendChild(btn);
        });
    }

    selectOption(selectedText, correctAnswer, concept, clickedBtn) {
        if (this.answered) return;
        this.answered = true;

        const isCorrect = selectedText === correctAnswer;
        if (isCorrect) this.stats.correct++;
        this.stats.total++;

        const feedback = document.getElementById('matcherFeedback');
        feedback.classList.add('show', isCorrect ? 'correct' : 'incorrect');

        if (isCorrect) {
            feedback.textContent = '✓ Correct!';
        } else {
            feedback.textContent = `✗ Not quite. Correct answer: "${correctAnswer}" — Tip: Click "☆ Mark Weak" above to save this for review.`;
        }

        document.querySelectorAll('.option-btn').forEach(btn => {
            if (btn.textContent === correctAnswer) {
                btn.classList.add('correct');
            } else if (btn === clickedBtn && !isCorrect) {
                btn.classList.add('incorrect');
            }
            btn.disabled = true;
        });

        document.getElementById('skipBtn').style.display = 'none';
        document.getElementById('showAnswerBtn').style.display = 'none';
        document.getElementById('nextBtn').style.display = 'inline-block';

        this.updateStats();
    }

    showAnswer() {
        if (this.answered || !this.activeDeck[this.currentIndex]) return;
        this.answered = true;

        const concept = this.activeDeck[this.currentIndex];
        const correctAnswer = this.quizDirection === 'term-to-def' ? concept.definition : concept.term;

        const feedback = document.getElementById('matcherFeedback');
        feedback.classList.add('show', 'correct');
        feedback.textContent = `Answer: "${correctAnswer}"`;

        document.querySelectorAll('.option-btn').forEach(btn => {
            if (btn.textContent === correctAnswer) btn.classList.add('correct');
            btn.disabled = true;
        });

        document.getElementById('skipBtn').style.display = 'none';
        document.getElementById('showAnswerBtn').style.display = 'none';
        document.getElementById('nextBtn').style.display = 'inline-block';
    }

    skip() {
        this.stats.skipped++;
        this.updateStats();
        this.nextConcept();
    }

    nextConcept() {
        this.currentIndex++;
        this.displayConcept();
    }

    showSessionResults() {
        const accuracy = this.stats.total > 0
            ? Math.round((this.stats.correct / this.stats.total) * 100)
            : 0;

        alert(
            `🎉 Deck Complete!\n\n` +
            `Correct: ${this.stats.correct} / ${this.stats.total}\n` +
            `Accuracy: ${accuracy}%\n` +
            `Skipped: ${this.stats.skipped}\n\n` +
            `Starting a newly shuffled round!`
        );
        this.buildDeckAndStart();
    }

    updateStats() {
        document.getElementById('correctCount').textContent = this.stats.correct;
        document.getElementById('skippedCount').textContent = this.stats.skipped;
        const accuracy = this.stats.total > 0
            ? Math.round((this.stats.correct / this.stats.total) * 100)
            : 0;
        document.getElementById('accuracy').textContent = `${accuracy}%`;
    }

    updateBadges() {
        const validWeakCount = this.concepts.filter(c => this.weakPoints.has(c.key)).length;
        document.getElementById('weakCountBadge').textContent = validWeakCount;
        document.getElementById('totalConceptBadge').textContent = this.concepts.length;
    }

    toggleWeakPoint(conceptKey) {
        if (this.weakPoints.has(conceptKey)) {
            this.weakPoints.delete(conceptKey);
        } else {
            this.weakPoints.add(conceptKey);
        }
        this.saveWeakPoints();
        this.updateBadges();

        const activeConcept = this.activeDeck[this.currentIndex];
        if (activeConcept && activeConcept.key === conceptKey) {
            this.updateMatcherMarkBtn(conceptKey);
        }
        if (this.currentMode === 'browse') this.displayBrowse();
        if (this.currentMode === 'weak-points') this.displayWeakPoints();
    }

    saveWeakPoints() {
        localStorage.setItem('pmpWeakPointKeys', JSON.stringify(Array.from(this.weakPoints)));
    }

    loadWeakPoints() {
        const saved = localStorage.getItem('pmpWeakPointKeys');
        if (saved) {
            try {
                this.weakPoints = new Set(JSON.parse(saved));
            } catch (_) {
                this.weakPoints = new Set();
            }
        }
    }

    displayWeakPoints() {
        const container = document.getElementById('weakPointsList');
        const weakConcepts = this.concepts.filter(c => this.weakPoints.has(c.key));

        if (weakConcepts.length === 0) {
            container.innerHTML =
                '<p class="empty-state">No weak points marked yet. Star tricky concepts during Concept Matcher or in Browse All!</p>';
            document.getElementById('clearWeakPointsBtn').style.display = 'none';
            document.getElementById('practiceWeakPointsBtn').style.display = 'none';
            return;
        }

        document.getElementById('clearWeakPointsBtn').style.display = 'inline-block';
        document.getElementById('practiceWeakPointsBtn').style.display = 'inline-block';

        container.innerHTML = weakConcepts.map(c => `
            <div class="concept-item weak-border">
                <div class="concept-item-header">
                    <div>
                        <span class="mini-topic">${this.escapeHtml(c.topic)}</span>
                        <div class="concept-item-term">${this.escapeHtml(c.term)}</div>
                    </div>
                    <button class="weak-point-remove" data-key="${this.escapeHtml(c.key)}">Remove</button>
                </div>
                <div class="concept-item-definition">${this.escapeHtml(c.definition)}</div>
            </div>
        `).join('');

        container.querySelectorAll('.weak-point-remove').forEach(btn => {
            btn.addEventListener('click', () => this.toggleWeakPoint(btn.dataset.key));
        });
    }

    clearAllWeakPoints() {
        if (confirm('Clear all marked weak points?')) {
            this.weakPoints.clear();
            this.saveWeakPoints();
            this.updateBadges();
            this.displayWeakPoints();
        }
    }

    practiceWeakPoints() {
        const weakConcepts = this.concepts.filter(c => this.weakPoints.has(c.key));
        if (weakConcepts.length === 0) return;
        this.practiceScope = 'weak-points';
        this.switchMode('matcher');
        this.buildDeckAndStart();
    }

    displayBrowse() {
        const container = document.getElementById('browseList');
        const query = (document.getElementById('searchInput').value || '').toLowerCase().trim();
        const topicFilter = document.getElementById('browseTopicSelect').value || 'all';

        const filtered = this.concepts.filter(c => {
            const matchesTopic = topicFilter === 'all' || c.topic === topicFilter;
            const matchesQuery = !query ||
                c.term.toLowerCase().includes(query) ||
                c.definition.toLowerCase().includes(query) ||
                c.topic.toLowerCase().includes(query);
            return matchesTopic && matchesQuery;
        });

        document.getElementById('browseResultsCount').textContent =
            `Showing ${filtered.length} of ${this.concepts.length} concepts`;

        if (filtered.length === 0) {
            container.innerHTML = '<p class="empty-state">No matching concepts found.</p>';
            return;
        }

        container.innerHTML = filtered.map(c => {
            const isMarked = this.weakPoints.has(c.key);
            return `
                <div class="concept-item">
                    <div class="concept-item-header">
                        <div>
                            <span class="mini-topic">${this.escapeHtml(c.topic)}</span>
                            <div class="concept-item-term">${this.escapeHtml(c.term)}</div>
                        </div>
                        <button class="concept-item-mark-btn ${isMarked ? 'marked' : ''}" data-key="${this.escapeHtml(c.key)}">
                            ${isMarked ? '⭐ Marked' : '☆ Mark'}
                        </button>
                    </div>
                    <div class="concept-item-definition">${this.escapeHtml(c.definition)}</div>
                </div>
            `;
        }).join('');

        container.querySelectorAll('.concept-item-mark-btn').forEach(btn => {
            btn.addEventListener('click', () => this.toggleWeakPoint(btn.dataset.key));
        });
    }
}

let app;
document.addEventListener('DOMContentLoaded', () => {
    app = new StudyApp();
});
