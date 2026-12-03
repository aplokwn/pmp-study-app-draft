// Study App - Main Application Logic

class StudyApp {
    constructor() {
        this.concepts = [];
        this.weakPoints = new Set();
        this.activeDeck = [];
        this.currentIndex = 0;
        this.stats = { correct: 0, skipped: 0, total: 0 };
        this.currentMode = 'matcher';
        this.answered = false;
        this.practiceMode = 'all'; // 'all' or 'weak-points'

        this.init();
    }

    async init() {
        this.loadWeakPoints();
        await this.loadConcepts();
        this.setupEventListeners();
        this.startMatcher('all');
    }

    async loadConcepts() {
        try {
            // Fixed path to match data/note.md
            const response = await fetch('data/note.md');
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const markdown = await response.text();
            this.concepts = this.parseMarkdown(markdown);
            console.log(`Loaded ${this.concepts.length} concepts`);
        } catch (error) {
            console.error('Error loading data/note.md (Note: Use Live Server or GitHub Pages, not file://):', error);
            this.concepts = this.getDefaultConcepts();
        }
    }

    cleanText(text) {
        return text
            .replace(/\*\*/g, '')
            .replace(/\*/g, '')
            .replace(/`/g, '')
            .replace(/\$([^$]+)\$/g, '$1') // Clean inline LaTeX markers
            .replace(/\\text\{([^}]+)\}/g, '$1')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .trim();
    }

    parseMarkdown(markdown) {
        const concepts = [];
        const seenTerms = new Set();
        const lines = markdown.split('\n');

        const addConcept = (rawTerm, rawDef) => {
            const term = this.cleanText(rawTerm).replace(/:$/, '').trim();
            const definition = this.cleanText(rawDef);

            // Filter out non-definitions, headers, or ultra-short values
            const ignoreTerms = ['what should you do?', 'what should you do first / do next?', 'what should have been done?', 'what should you not do?', 'remember'];
            if (
                term && definition &&
                term.length > 1 && term.length < 75 &&
                definition.length > 12 &&
                !ignoreTerms.includes(term.toLowerCase()) &&
                !seenTerms.has(term.toLowerCase())
            ) {
                seenTerms.add(term.toLowerCase());
                concepts.push({
                    id: concepts.length,
                    term: term,
                    definition: definition
                });
            }
        };

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();

            // 1. Match "**Term:** Definition" OR "**Term**: Definition" (with or without bullet/number)
            const bulletMatch = line.match(/^(?:[-*+]|\d+\.)?\s*\*\*([^*]+?)(?::\*\*|\*\*:)\s*(.+)/);
            if (bulletMatch) {
                addConcept(bulletMatch[1], bulletMatch[2]);
                continue;
            }

            // 2. Match 2-column Markdown Tables: "| **Term** | Definition |"
            const tableMatch = line.match(/^\|\s*\*\*([^*|]+)\*\*\s*\|\s*([^|]+)\|\s*$/);
            if (tableMatch && !tableMatch[2].includes('---')) {
                addConcept(tableMatch[1], tableMatch[2]);
            }
        }

        return concepts.length > 0 ? concepts : this.getDefaultConcepts();
    }

    getDefaultConcepts() {
        return [
            { id: 0, term: "Project", definition: "Temporary endeavor undertaken to create a unique product, service, or result" },
            { id: 1, term: "Project Manager", definition: "Person assigned by the performing organization to lead the team responsible for delivering business value" },
            { id: 2, term: "Scope Creep", definition: "When scope or features are added that were not planned for and not approved" },
            { id: 3, term: "Risk", definition: "An uncertain event or condition that, if it occurs, has a positive or negative effect on project objectives" },
            { id: 4, term: "Stakeholder", definition: "Anyone affected or who thinks they are affected by the project" },
            { id: 5, term: "Work Breakdown Structure", definition: "Hierarchical decomposition of the total scope of work to be carried out by the project team" },
            { id: 6, term: "Critical Path", definition: "The longest sequence of activities which determines the shortest time to complete the project" },
            { id: 7, term: "Earned Value", definition: "The value of work actually completed at a given point in time" }
        ];
    }

    setupEventListeners() {
        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.dataset.mode;
                if (mode === 'matcher') this.practiceMode = 'all';
                this.switchMode(mode);
            });
        });

        document.getElementById('skipBtn').addEventListener('click', () => this.skip());
        document.getElementById('showAnswerBtn').addEventListener('click', () => this.showAnswer());
        document.getElementById('nextBtn').addEventListener('click', () => this.nextConcept());

        const matcherMarkBtn = document.getElementById('matcherMarkBtn');
        if (matcherMarkBtn) {
            matcherMarkBtn.addEventListener('click', () => {
                const currentConcept = this.activeDeck[this.currentIndex];
                if (currentConcept) {
                    this.toggleWeakPoint(currentConcept.id);
                    this.updateMatcherMarkButton(currentConcept.id);
                }
            });
        }

        document.getElementById('clearWeakPointsBtn').addEventListener('click', () => this.clearAllWeakPoints());
        document.getElementById('practiceWeakPointsBtn').addEventListener('click', () => this.practiceWeakPoints());
        document.getElementById('searchInput').addEventListener('input', (e) => this.filterConcepts(e.target.value));
    }

    switchMode(mode) {
        this.currentMode = mode;

        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.mode === mode);
        });

        document.querySelectorAll('.mode-section').forEach(section => {
            section.classList.remove('active');
        });

        const modeMap = {
            'matcher': 'matcher-mode',
            'weak-points': 'weak-points-mode',
            'browse': 'browse-mode'
        };

        document.getElementById(modeMap[mode]).classList.add('active');

        if (mode === 'matcher') {
            this.startMatcher(this.practiceMode);
        } else if (mode === 'weak-points') {
            this.displayWeakPoints();
        } else if (mode === 'browse') {
            this.displayBrowse();
        }
    }

    shuffleArray(arr) {
        const copy = [...arr];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    startMatcher(practiceType = 'all') {
        this.practiceMode = practiceType;
        const pool = this.practiceMode === 'weak-points'
            ? this.concepts.filter(c => this.weakPoints.has(c.id))
            : this.concepts;

        if (pool.length === 0) {
            alert('No weak points marked yet! Switching to all concepts.');
            this.practiceMode = 'all';
            this.activeDeck = this.shuffleArray(this.concepts);
        } else {
            this.activeDeck = this.shuffleArray(pool);
        }

        const titleEl = document.getElementById('matcherTitle');
        if (titleEl) {
            titleEl.textContent = this.practiceMode === 'weak-points'
                ? '⭐ Weak Points Review'
                : 'Concept Matching Challenge';
        }

        this.currentIndex = 0;
        this.stats = { correct: 0, skipped: 0, total: 0 };
        this.updateStats();
        this.displayConcept();
    }

    updateMatcherMarkButton(conceptId) {
        const btn = document.getElementById('matcherMarkBtn');
        if (!btn) return;
        const isMarked = this.weakPoints.has(conceptId);
        btn.classList.toggle('marked', isMarked);
        btn.textContent = isMarked ? '⭐ Marked as Weak Point' : '☆ Mark Weak Point';
    }

    displayConcept() {
        if (this.currentIndex >= this.activeDeck.length) {
            this.showResults();
            return;
        }

        const concept = this.activeDeck[this.currentIndex];
        this.answered = false;

        document.getElementById('conceptTerm').textContent = concept.term;
        this.updateMatcherMarkButton(concept.id);

        // Always pull distractors from the full concept list so even 1-2 weak points get 4 options
        const options = this.generateOptions(concept, this.concepts);
        this.displayOptions(options, concept);

        document.getElementById('currentIndex').textContent = this.currentIndex + 1;
        document.getElementById('totalCount').textContent = this.activeDeck.length;
        const progress = ((this.currentIndex + 1) / this.activeDeck.length) * 100;
        document.getElementById('progressFill').style.width = progress + '%';

        const feedback = document.getElementById('matcherFeedback');
        feedback.classList.remove('show', 'correct', 'incorrect');
        feedback.textContent = '';

        document.getElementById('skipBtn').style.display = 'inline-block';
        document.getElementById('showAnswerBtn').style.display = 'inline-block';
        document.getElementById('nextBtn').style.display = 'none';
    }

    generateOptions(concept, fullPool) {
        const options = [concept.definition];
        const otherConcepts = fullPool.filter(c => c.id !== concept.id);

        while (options.length < 4 && otherConcepts.length > 0) {
            const randomIndex = Math.floor(Math.random() * otherConcepts.length);
            options.push(otherConcepts[randomIndex].definition);
            otherConcepts.splice(randomIndex, 1);
        }

        return this.shuffleArray(options);
    }

    displayOptions(options, concept) {
        const container = document.getElementById('matcherOptions');
        container.innerHTML = '';

        options.forEach(option => {
            const btn = document.createElement('button');
            btn.className = 'option-btn';
            btn.textContent = option;
            btn.addEventListener('click', () => this.selectOption(option, concept, btn));
            container.appendChild(btn);
        });
    }

    selectOption(option, concept, btn) {
        if (this.answered) return;

        this.answered = true;
        const isCorrect = option === concept.definition;

        if (isCorrect) {
            this.stats.correct++;
        }
        this.stats.total++;

        const feedback = document.getElementById('matcherFeedback');
        feedback.classList.add('show', isCorrect ? 'correct' : 'incorrect');
        feedback.textContent = isCorrect
            ? '✓ Correct! Well done!'
            : `✗ Incorrect. Correct definition: "${concept.definition}"`;

        document.querySelectorAll('.option-btn').forEach(b => {
            if (b.textContent === concept.definition) {
                b.classList.add('correct');
            } else if (b === btn && !isCorrect) {
                b.classList.add('incorrect');
            }
            b.disabled = true;
        });

        document.getElementById('skipBtn').style.display = 'none';
        document.getElementById('showAnswerBtn').style.display = 'none';
        document.getElementById('nextBtn').style.display = 'inline-block';

        this.updateStats();
    }

    showAnswer() {
        if (this.answered) return;
        const concept = this.activeDeck[this.currentIndex];

        const feedback = document.getElementById('matcherFeedback');
        feedback.classList.add('show', 'correct');
        feedback.textContent = `Answer: "${concept.definition}"`;

        document.querySelectorAll('.option-btn').forEach(btn => {
            if (btn.textContent === concept.definition) {
                btn.classList.add('correct');
            }
            btn.disabled = true;
        });

        document.getElementById('skipBtn').style.display = 'none';
        document.getElementById('showAnswerBtn').style.display = 'none';
        document.getElementById('nextBtn').style.display = 'inline-block';

        this.answered = true;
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

    showResults() {
        const accuracy = this.stats.total > 0
            ? Math.round((this.stats.correct / this.stats.total) * 100)
            : 0;

        alert(
            `🎉 Session Complete!\n\n` +
            `Correct: ${this.stats.correct}/${this.stats.total}\n` +
            `Accuracy: ${accuracy}%\n` +
            `Skipped: ${this.stats.skipped}`
        );
        this.startMatcher(this.practiceMode);
    }

    updateStats() {
        document.getElementById('correctCount').textContent = this.stats.correct;
        document.getElementById('skippedCount').textContent = this.stats.skipped;

        const accuracy = this.stats.total > 0
            ? Math.round((this.stats.correct / this.stats.total) * 100)
            : 0;
        document.getElementById('accuracy').textContent = accuracy + '%';
    }

    toggleWeakPoint(conceptId) {
        if (this.weakPoints.has(conceptId)) {
            this.weakPoints.delete(conceptId);
        } else {
            this.weakPoints.add(conceptId);
        }
        this.saveWeakPoints();
    }

    markWeakPoint(conceptId) {
        this.toggleWeakPoint(conceptId);
        if (this.currentMode === 'browse') {
            const query = document.getElementById('searchInput').value;
            this.filterConcepts(query);
        } else if (this.currentMode === 'weak-points') {
            this.displayWeakPoints();
        }
    }

    saveWeakPoints() {
        localStorage.setItem('pmpWeakPoints', JSON.stringify(Array.from(this.weakPoints)));
    }

    loadWeakPoints() {
        const saved = localStorage.getItem('pmpWeakPoints');
        if (saved) {
            this.weakPoints = new Set(JSON.parse(saved));
        }
    }

    displayWeakPoints() {
        const container = document.getElementById('weakPointsList');
        const weakPointConcepts = this.concepts.filter(c => this.weakPoints.has(c.id));

        if (weakPointConcepts.length === 0) {
            container.innerHTML = '<p class="empty-state">No weak points marked yet. Mark concepts during quizzes or in Browse All mode!</p>';
            document.getElementById('clearWeakPointsBtn').style.display = 'none';
            document.getElementById('practiceWeakPointsBtn').style.display = 'none';
            return;
        }

        container.innerHTML = weakPointConcepts.map(concept => `
            <div class="weak-point-item">
                <div class="weak-point-term">${concept.term}</div>
                <div class="weak-point-definition">${concept.definition}</div>
                <button class="weak-point-remove" onclick="app.markWeakPoint(${concept.id})">Remove</button>
            </div>
        `).join('');

        document.getElementById('clearWeakPointsBtn').style.display = 'inline-block';
        document.getElementById('practiceWeakPointsBtn').style.display = 'inline-block';
    }

    clearAllWeakPoints() {
        if (confirm('Are you sure you want to clear all weak points?')) {
            this.weakPoints.clear();
            this.saveWeakPoints();
            this.displayWeakPoints();
        }
    }

    practiceWeakPoints() {
        if (this.weakPoints.size === 0) {
            alert('No weak points to practice');
            return;
        }
        this.practiceMode = 'weak-points';
        this.switchMode('matcher');
    }

    displayBrowse() {
        const query = document.getElementById('searchInput').value || '';
        this.filterConcepts(query);
    }

    filterConcepts(query) {
        const container = document.getElementById('browseList');
        const q = query.toLowerCase();
        const filtered = this.concepts.filter(concept =>
            concept.term.toLowerCase().includes(q) ||
            concept.definition.toLowerCase().includes(q)
        );

        container.innerHTML = filtered.map(concept => `
            <div class="concept-item">
                <div class="concept-item-header">
                    <div class="concept-item-term">${concept.term}</div>
                    <button class="concept-item-mark-btn ${this.weakPoints.has(concept.id) ? 'marked' : ''}" 
                            onclick="app.markWeakPoint(${concept.id})">
                        ${this.weakPoints.has(concept.id) ? '⭐ Marked' : '☆ Mark'}
                    </button>
                </div>
                <div class="concept-item-definition">${concept.definition}</div>
            </div>
        `).join('');
    }
}

let app;
document.addEventListener('DOMContentLoaded', () => {
    app = new StudyApp();
});
