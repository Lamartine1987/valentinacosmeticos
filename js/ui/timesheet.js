import { firebase, db } from '../config/firebase.js';

export const timesheetModule = {
    timesheetConfig: {
        defaultWeekdayHours: '08:00',
        defaultSaturdayHours: '04:00',
        monthlyDivisor: 220,
        toleranceMinutes: 10,
        defaultOvertimePercent: 50,
        sundayOvertimePercent: 100,
        compensateDeficits: true,
        managersCanView: true,
        managersCanSeeValues: true
    },
    timesheetRecords: [],
    timesheetTodayRecord: null,
    timesheetClockInterval: null,
    timesheetActiveTab: 'my',

    setupTimesheet() {
        const monthInputMy = document.getElementById('ts-my-month');
        const startInputTeam = document.getElementById('ts-team-start');
        const endInputTeam = document.getElementById('ts-team-end');
        const now = new Date();
        const currentMonth = this.getLocalMonthISO(now);
        const firstDayISO = `${currentMonth}-01`;
        const lastDayObj = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        const lastDayISO = this.getLocalDateISO(lastDayObj);

        if (monthInputMy && !monthInputMy.value) monthInputMy.value = currentMonth;
        if (startInputTeam && !startInputTeam.value) startInputTeam.value = firstDayISO;
        if (endInputTeam && !endInputTeam.value) endInputTeam.value = lastDayISO;

        this.startTimesheetClock();
    },

    getLocalDateISO(dateObj = new Date()) {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        const d = String(dateObj.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    },

    getLocalMonthISO(dateObj = new Date()) {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        return `${y}-${m}`;
    },

    startTimesheetClock() {
        if (this.timesheetClockInterval) clearInterval(this.timesheetClockInterval);
        const tick = () => {
            const now = new Date();
            const clockEl = document.getElementById('ts-live-clock');
            const dateEl = document.getElementById('ts-live-date');
            if (clockEl) {
                clockEl.textContent = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            }
            if (dateEl) {
                dateEl.textContent = now.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
            }
        };
        tick();
        this.timesheetClockInterval = setInterval(tick, 1000);
    },

    canCurrentUserViewTeamTimesheet() {
        const profile = this.currentUserProfile;
        if (!profile) return false;
        if (profile.role === 'admin') return true;
        if (profile.role === 'manager') {
            if (this.timesheetConfig && this.timesheetConfig.managersCanView === false) return false;
            if (profile.canViewTimesheet === false) return false;
            return true;
        }
        return false;
    },

    canCurrentUserSeeTimesheetValues() {
        const profile = this.currentUserProfile;
        if (!profile) return false;
        if (profile.role === 'admin') return true;
        if (profile.role === 'manager') {
            return this.canCurrentUserViewTeamTimesheet() && (this.timesheetConfig?.managersCanSeeValues !== false);
        }
        return false;
    },

    async loadTimesheetConfig() {
        if (!db) return;
        try {
            const doc = await db.collection('settings').doc('timesheet_config').get();
            if (doc.exists) {
                this.timesheetConfig = { ...this.timesheetConfig, ...doc.data() };
            }
            this.applyTimesheetTabVisibility();
            this.populateTimesheetConfigForm();
        } catch (e) {
            console.error('Erro ao carregar configurações de ponto:', e);
        }
    },

    applyTimesheetTabVisibility() {
        const role = this.currentUserProfile?.role || 'seller';
        const tabTeamBtn = document.getElementById('ts-tab-btn-team');
        const tabConfigBtn = document.getElementById('ts-tab-btn-config');
        const storeFilterWrap = document.getElementById('ts-team-store-wrap');
        const btnManualAdd = document.getElementById('ts-btn-manual-add');
        const btnAddFolga = document.getElementById('ts-btn-add-folga');

        const canTeam = this.canCurrentUserViewTeamTimesheet();
        if (tabTeamBtn) tabTeamBtn.style.display = canTeam ? 'inline-flex' : 'none';
        if (tabConfigBtn) tabConfigBtn.style.display = role === 'admin' ? 'inline-flex' : 'none';
        if (storeFilterWrap) storeFilterWrap.style.display = role === 'admin' ? 'flex' : 'none';
        if (btnManualAdd) btnManualAdd.style.display = role === 'admin' ? 'inline-flex' : 'none';
        if (btnAddFolga) btnAddFolga.style.display = role === 'admin' ? 'inline-flex' : 'none';

        // Se o gerente perdeu permissão enquanto estava na aba da equipe, volta para Meu Ponto
        if (this.timesheetActiveTab === 'team' && !canTeam) {
            this.switchTimesheetTab('my');
        }
        if (this.timesheetActiveTab === 'config' && role !== 'admin') {
            this.switchTimesheetTab('my');
        }
    },

    switchTimesheetTab(tabName) {
        this.timesheetActiveTab = tabName;
        const tabs = ['my', 'team', 'config'];
        tabs.forEach(t => {
            const btn = document.getElementById(`ts-tab-btn-${t}`);
            const pane = document.getElementById(`ts-pane-${t}`);
            if (btn) {
                btn.classList.toggle('active', t === tabName);
                btn.style.background = t === tabName ? 'var(--primary)' : 'white';
                btn.style.color = t === tabName ? 'white' : 'var(--text-main)';
                btn.style.borderColor = t === tabName ? 'var(--primary)' : 'var(--border)';
            }
            if (pane) pane.style.display = t === tabName ? 'block' : 'none';
        });

        if (tabName === 'my') {
            this.loadMyTimesheet();
        } else if (tabName === 'team') {
            this.loadTeamTimesheet();
        } else if (tabName === 'config') {
            this.populateTimesheetConfigForm();
            this.renderTimesheetUsersConfigTable();
        }
    },

    async openTimesheetPage() {
        await this.loadTimesheetConfig();
        if (!this.teamUsersList || this.teamUsersList.length === 0) {
            await this.ensureTimesheetUsersLoaded();
        }
        this.applyTimesheetTabVisibility();
        this.switchTimesheetTab(this.timesheetActiveTab || 'my');
    },

    async ensureTimesheetUsersLoaded() {
        if (!db) return [];
        try {
            const snap = await db.collection('users').get();
            const list = [];
            snap.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
            this.teamUsersList = list;
            return list;
        } catch (e) {
            console.error('Erro ao carregar colaboradores para ponto:', e);
            return this.teamUsersList || [];
        }
    },

    // --- MARCAÇÃO DE PONTO (COLABORADOR) ---

    async loadMyTimesheet() {
        if (!db || !this.user) return;
        const monthInput = document.getElementById('ts-my-month');
        const selectedMonth = (monthInput && monthInput.value) ? monthInput.value : this.getLocalMonthISO();
        if (monthInput && !monthInput.value) monthInput.value = selectedMonth;

        const todayISO = this.getLocalDateISO();
        const todayDocId = `${this.user.uid}_${todayISO}`;

        try {
            const todayDoc = await db.collection('time_records').doc(todayDocId).get();
            this.timesheetTodayRecord = todayDoc.exists ? { id: todayDoc.id, ...todayDoc.data() } : null;
            this.renderTodayPunchCard();

            const snap = await db.collection('time_records')
                .where('userId', '==', this.user.uid)
                .where('month', '==', selectedMonth)
                .get();

            const myRecords = [];
            snap.forEach(doc => myRecords.push({ id: doc.id, ...doc.data() }));
            myRecords.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

            this.renderMyTimesheetTable(myRecords);
        } catch (e) {
            console.error('Erro ao carregar meu ponto:', e);
            if (typeof this.showToast === 'function') this.showToast('Erro ao carregar registros de ponto.', 'error');
        }
    },

    getRecordPunches(rec) {
        if (!rec) return [];
        if (Array.isArray(rec.punches) && rec.punches.length > 0) {
            return rec.punches.filter(p => p && p.time);
        }
        const list = [];
        if (rec.clockIn) list.push({ type: 'in', time: rec.clockIn });
        if (rec.lunchOut) list.push({ type: 'out', time: rec.lunchOut });
        if (rec.lunchIn) list.push({ type: 'in', time: rec.lunchIn });
        if (rec.clockOut) list.push({ type: 'out', time: rec.clockOut });
        return list;
    },

    formatPunchesHtml(rec) {
        const punches = this.getRecordPunches(rec);
        if (punches.length === 0) return '<span style="color:var(--text-muted);">-</span>';
        const pairs = [];
        for (let i = 0; i < punches.length; i += 2) {
            const pIn = punches[i];
            const pOut = punches[i + 1];
            const label = pOut ? `${pIn.time} &rarr; ${pOut.time}` : `${pIn.time} &rarr; <span style="color:#D97706;">em aberto</span>`;
            pairs.push(`<span style="display:inline-flex; align-items:center; gap:4px; background:#F8FAFC; border:1px solid var(--border); padding:3px 8px; border-radius:6px; font-size:12px; font-weight:600; white-space:nowrap;">${label}</span>`);
        }
        return `<div style="display:flex; flex-wrap:wrap; gap:6px;">${pairs.join('')}</div>`;
    },

    formatPunchesText(rec) {
        const punches = this.getRecordPunches(rec);
        if (punches.length === 0) return '-';
        const pairs = [];
        for (let i = 0; i < punches.length; i += 2) {
            const pIn = punches[i];
            const pOut = punches[i + 1];
            pairs.push(pOut ? `${pIn.time} - ${pOut.time}` : `${pIn.time} - ...`);
        }
        return pairs.join(' | ');
    },

    renderTodayPunchCard() {
        const rec = this.timesheetTodayRecord || {};
        const punches = this.getRecordPunches(rec);
        const lastPunch = punches.length > 0 ? punches[punches.length - 1] : null;
        const isWorkingNow = lastPunch && lastPunch.type === 'in';

        const btnIn = document.getElementById('ts-btn-in');
        const btnOut = document.getElementById('ts-btn-out');
        const txtIn = document.getElementById('ts-today-in');
        const txtOut = document.getElementById('ts-today-out');
        const statusBanner = document.getElementById('ts-today-status');
        const listEl = document.getElementById('ts-today-punches-list');

        const setBtnState = (btn, enabled) => {
            if (!btn) return;
            btn.disabled = !enabled;
            btn.style.opacity = enabled ? '1' : '0.45';
            btn.style.cursor = enabled ? 'pointer' : 'not-allowed';
            btn.style.borderColor = enabled ? 'var(--primary)' : '#E2E8F0';
        };

        // Alternância automática: Entrada -> Saída -> Entrada (volta almoço) -> Saída (fim expediente)
        setBtnState(btnIn, !isWorkingNow);
        setBtnState(btnOut, !!isWorkingNow);

        if (txtIn) {
            if (!isWorkingNow) {
                txtIn.textContent = punches.length === 0 ? 'Registrar 1ª entrada' : 'Registrar nova entrada';
            } else {
                txtIn.textContent = `Última: ${lastPunch.time}`;
            }
        }
        if (txtOut) {
            if (isWorkingNow) {
                txtOut.textContent = 'Clique para sair / almoço';
            } else {
                const lastOut = [...punches].reverse().find(p => p.type === 'out');
                txtOut.textContent = lastOut ? `Última: ${lastOut.time}` : 'Aguardando entrada';
            }
        }

        if (listEl) {
            if (punches.length === 0) {
                listEl.innerHTML = '';
            } else {
                listEl.innerHTML = punches.map((p, idx) => {
                    const isIn = p.type === 'in';
                    const bg = isIn ? '#ECFDF5' : '#FEF2F2';
                    const color = isIn ? '#065F46' : '#991B1B';
                    const icon = isIn ? 'fa-sign-in-alt' : 'fa-sign-out-alt';
                    const lbl = isIn ? 'Entrada' : 'Saída';
                    return `<span style="display:inline-flex; align-items:center; gap:6px; background:${bg}; color:${color}; padding:5px 10px; border-radius:999px; font-size:12px; font-weight:700;"><i class="fas ${icon}"></i> ${lbl} ${p.time}</span>`;
                }).join('<span style="color:#CBD5E1; align-self:center;">&rarr;</span>');
            }
        }

        if (statusBanner) {
            if (isWorkingNow) {
                statusBanner.innerHTML = `<i class="fas fa-briefcase" style="color:#2563EB;"></i> Em expediente desde <strong>${lastPunch.time}</strong> (${punches.length} marcação(ões) hoje).`;
                statusBanner.style.background = '#EFF6FF';
                statusBanner.style.color = '#1E40AF';
            } else if (punches.length > 0) {
                const calc = this.calculateDayMetrics(rec, this.currentUserProfile);
                statusBanner.innerHTML = `<i class="fas fa-check-circle" style="color:#10B981;"></i> Saída registrada às <strong>${lastPunch.time}</strong> &bull; Total acumulado hoje: <strong>${this.formatMinutes(calc.workedMinutes)}</strong>`;
                statusBanner.style.background = '#ECFDF5';
                statusBanner.style.color = '#065F46';
            } else {
                statusBanner.innerHTML = `<i class="fas fa-clock" style="color:#64748B;"></i> Você ainda não registrou sua entrada hoje.`;
                statusBanner.style.background = '#F8FAFC';
                statusBanner.style.color = '#475569';
            }
        }
    },

    async registerPunch(type) {
        if (!db || !this.user) return;
        if (type !== 'in' && type !== 'out') return;
        const label = type === 'in' ? 'Entrada' : 'Saída';

        const todayISO = this.getLocalDateISO();
        const monthISO = todayISO.substring(0, 7);
        const docId = `${this.user.uid}_${todayISO}`;
        const docRef = db.collection('time_records').doc(docId);

        const btn = document.getElementById(type === 'in' ? 'ts-btn-in' : 'ts-btn-out');
        const originalHtml = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Registrando...';
        }

        try {
            let storeId = this.currentUserProfile?.storeId || 'loja_1';
            if (storeId === 'matriz') storeId = 'loja_1';
            if (storeId === 'filial_1') storeId = 'loja_2';

            // 1. Grava serverTimestamp oficial do Firebase para obter o horário oficial do servidor
            await docRef.set({
                userId: this.user.uid,
                userName: this.currentUserProfile?.name || this.user.email || 'Colaborador',
                storeId: storeId,
                date: todayISO,
                month: monthISO,
                lastPunchServerTs: firebase.firestore.FieldValue.serverTimestamp(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });

            // 2. Lê de volta para capturar o horário oficial e anexar ao array de batidas
            const savedSnap = await docRef.get();
            const savedData = savedSnap.data() || {};
            const serverTs = savedData.lastPunchServerTs;
            const officialDate = (serverTs && typeof serverTs.toDate === 'function') ? serverTs.toDate() : new Date();
            const officialTimeStr = `${String(officialDate.getHours()).padStart(2, '0')}:${String(officialDate.getMinutes()).padStart(2, '0')}`;

            const punches = this.getRecordPunches(savedData);
            punches.push({ type, time: officialTimeStr });

            const mirrorFields = {
                punches,
                clockIn: punches[0]?.time || '',
                lunchOut: punches.length >= 4 ? punches[1]?.time : '',
                lunchIn: punches.length >= 4 ? punches[2]?.time : '',
                clockOut: punches.length >= 2 && punches[punches.length - 1].type === 'out' ? punches[punches.length - 1].time : ''
            };

            // Congela as regras vigentes no momento da primeira marcação do dia
            // para que futuras alterações de lei/salário/jornada não alterem o passado
            if (!savedData.appliedRules) {
                mirrorFields.appliedRules = this.buildAppliedRulesSnapshot(this.currentUserProfile);
            }
            if (!savedData.createdAt) {
                mirrorFields.createdAt = new Date().toISOString();
            }

            await docRef.set(mirrorFields, { merge: true });

            if (typeof this.showToast === 'function') {
                this.showToast(`${label} registrada às ${officialTimeStr}!`, 'success');
            }
            await this.loadMyTimesheet();
        } catch (e) {
            console.error('Erro ao registrar ponto:', e);
            if (typeof this.showToast === 'function') {
                this.showToast('Erro ao registrar ponto: ' + e.message, 'error');
            }
        } finally {
            if (btn) btn.innerHTML = originalHtml;
            this.renderTodayPunchCard();
        }
    },

    // --- MOTOR DE CÁLCULO DE HORAS E HORAS EXTRAS (R$) ---

    parseTimeToMinutes(hhmm) {
        if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return null;
        const [h, m] = hhmm.split(':').map(n => parseInt(n, 10));
        if (isNaN(h) || isNaN(m)) return null;
        return h * 60 + m;
    },

    formatMinutes(totalMinutes, showSign = false) {
        if (totalMinutes === null || totalMinutes === undefined || isNaN(totalMinutes)) return '00h 00m';
        const sign = totalMinutes < 0 ? '-' : (showSign && totalMinutes > 0 ? '+' : '');
        const abs = Math.round(Math.abs(totalMinutes));
        const h = Math.floor(abs / 60);
        const m = abs % 60;
        return `${sign}${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
    },

    hoursValueToMinutes(val, fallbackMinutes = 0) {
        if (val === null || val === undefined || val === '') return fallbackMinutes;
        if (typeof val === 'string') {
            const trimmed = val.trim();
            if (!trimmed) return fallbackMinutes;
            if (trimmed.includes(':')) {
                const parsed = this.parseTimeToMinutes(trimmed);
                return parsed !== null ? parsed : fallbackMinutes;
            }
            const num = parseFloat(trimmed.replace(',', '.'));
            return isNaN(num) ? fallbackMinutes : Math.round(num * 60);
        }
        if (typeof val === 'number' && !isNaN(val)) {
            return Math.round(val * 60);
        }
        return fallbackMinutes;
    },

    hoursValueToHHMM(val) {
        if (val === null || val === undefined || val === '') return '';
        const mins = this.hoursValueToMinutes(val, null);
        if (mins === null || isNaN(mins) || mins < 0) return '';
        const clamped = Math.min(mins, 23 * 60 + 59);
        const h = Math.floor(clamped / 60);
        const m = clamped % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    },

    extractGlobalCalcRules(cfg = {}) {
        return {
            defaultWeekdayHours: this.hoursValueToHHMM(cfg.defaultWeekdayHours) || '08:00',
            defaultSaturdayHours: this.hoursValueToHHMM(cfg.defaultSaturdayHours) || '04:00',
            monthlyDivisor: parseFloat(cfg.monthlyDivisor) || 220,
            toleranceMinutes: parseInt(cfg.toleranceMinutes ?? 10, 10) || 0,
            defaultOvertimePercent: parseFloat(cfg.defaultOvertimePercent) ?? 50,
            sundayOvertimePercent: parseFloat(cfg.sundayOvertimePercent) ?? 100
        };
    },

    extractUserCalcRules(userObj = {}) {
        return {
            salary: userObj && userObj.salary !== undefined && userObj.salary !== null && userObj.salary !== '' ? parseFloat(userObj.salary) : null,
            hourlyRate: userObj && userObj.hourlyRate !== undefined && userObj.hourlyRate !== null && userObj.hourlyRate !== '' ? parseFloat(userObj.hourlyRate) : null,
            overtimePercent: userObj && userObj.overtimePercent !== undefined && userObj.overtimePercent !== null && userObj.overtimePercent !== '' ? parseFloat(userObj.overtimePercent) : null,
            weekdayHours: userObj && userObj.weekdayHours !== undefined && userObj.weekdayHours !== null && userObj.weekdayHours !== '' ? this.hoursValueToHHMM(userObj.weekdayHours) : null,
            saturdayHours: userObj && userObj.saturdayHours !== undefined && userObj.saturdayHours !== null && userObj.saturdayHours !== '' ? this.hoursValueToHHMM(userObj.saturdayHours) : null
        };
    },

    getTimestampMs(val) {
        if (!val) return null;
        if (typeof val === 'number' && !isNaN(val)) return val;
        if (typeof val === 'string') {
            const ms = Date.parse(val);
            return isNaN(ms) ? null : ms;
        }
        if (typeof val.toDate === 'function') {
            return val.toDate().getTime();
        }
        if (typeof val.seconds === 'number') {
            return val.seconds * 1000;
        }
        return null;
    },

    getRecordRefTimeMs(record) {
        if (!record) return null;
        const createdMs = this.getTimestampMs(record.createdAt);
        if (createdMs !== null) return createdMs;
        const punchServerMs = this.getTimestampMs(record.lastPunchServerTs);
        if (punchServerMs !== null) return punchServerMs;
        if (record.date && typeof record.date === 'string') {
            const [y, m, d] = record.date.split('-').map(Number);
            if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
                const punches = this.getRecordPunches(record);
                if (punches.length > 0 && punches[0].time && punches[0].time.includes(':')) {
                    const [hh, mm] = punches[0].time.split(':').map(Number);
                    if (!isNaN(hh) && !isNaN(mm)) {
                        return new Date(y, m - 1, d, hh, mm, 0).getTime();
                    }
                }
                const updatedMs = this.getTimestampMs(record.updatedAt);
                if (updatedMs !== null && this.getLocalDateISO(new Date(updatedMs)) === record.date) {
                    return updatedMs;
                }
                // Sem horário específico no dia: assume 00:00 do dia para não herdar mudança feita depois
                return new Date(y, m - 1, d, 0, 0, 0).getTime();
            }
        }
        return null;
    },

    pickHistoricalEntry(historyArr, record) {
        if (!Array.isArray(historyArr) || historyArr.length === 0 || !record || !record.date) return null;
        const recDate = record.date;
        const recMs = this.getRecordRefTimeMs(record);
        const sorted = [...historyArr].sort((a, b) => {
            const dCmp = (a.effectiveFrom || '').localeCompare(b.effectiveFrom || '');
            if (dCmp !== 0) return dCmp;
            return (a.changedAt || '').localeCompare(b.changedAt || '');
        });

        let chosen = null;
        for (const entry of sorted) {
            const effDate = entry.effectiveFrom || '1970-01-01';
            if (effDate < recDate) {
                chosen = entry;
            } else if (effDate === recDate) {
                const changedMs = this.getTimestampMs(entry.changedAt);
                if (changedMs === null || (recMs !== null && recMs >= changedMs)) {
                    chosen = entry;
                }
            }
        }
        return chosen || sorted[0];
    },

    buildAppliedRulesSnapshot(userObj, record = null) {
        const rates = this.getUserTimesheetRates(userObj, record);
        return {
            weekdayMinutes: rates.weekdayMinutes,
            saturdayMinutes: rates.saturdayMinutes,
            monthlyDivisor: rates.monthlyDivisor,
            salary: rates.salary,
            baseHourlyRate: rates.baseHourlyRate,
            overtimePercent: rates.overtimePercent,
            sundayPercent: rates.sundayPercent,
            toleranceMinutes: rates.toleranceMinutes
        };
    },

    getNormalizedGlobalRulesHistory() {
        const cfg = this.timesheetConfig || {};
        const raw = Array.isArray(cfg.rulesHistory) ? cfg.rulesHistory : [];
        const byDate = {};

        raw.forEach(entry => {
            if (!entry) return;
            const key = entry.effectiveFrom || '1970-01-01';
            // Em caso de múltiplas entradas na mesma data, mantém a mais recente
            if (!byDate[key] || (entry.changedAt || '') >= (byDate[key].changedAt || '')) {
                byDate[key] = {
                    effectiveFrom: key,
                    changedAt: entry.changedAt || (key === '1970-01-01' ? '1970-01-01T00:00:00.000Z' : new Date().toISOString()),
                    ...this.extractGlobalCalcRules(entry)
                };
            }
        });

        if (Object.keys(byDate).length === 0) {
            byDate['1970-01-01'] = {
                effectiveFrom: '1970-01-01',
                changedAt: '1970-01-01T00:00:00.000Z',
                ...this.extractGlobalCalcRules(cfg)
            };
        }

        return Object.values(byDate).sort((a, b) => (a.effectiveFrom || '').localeCompare(b.effectiveFrom || ''));
    },

    pickEffectiveGlobalRuleForDate(dateISO) {
        const history = this.getNormalizedGlobalRulesHistory();
        const targetDate = dateISO || this.getLocalDateISO();
        let chosen = history[0];
        for (const entry of history) {
            if ((entry.effectiveFrom || '1970-01-01') <= targetDate) {
                chosen = entry;
            }
        }
        return chosen;
    },

    formatISODateBR(iso) {
        if (!iso || typeof iso !== 'string' || !iso.includes('-')) return iso || '';
        const [y, m, d] = iso.split('-');
        return `${d}/${m}/${y}`;
    },

    shiftISODate(iso, deltaDays) {
        if (!iso || typeof iso !== 'string') return '';
        const [y, m, d] = iso.split('-').map(Number);
        if (isNaN(y) || isNaN(m) || isNaN(d)) return iso;
        const dt = new Date(y, m - 1, d + deltaDays);
        return this.getLocalDateISO(dt);
    },

    getUserTimesheetRates(userObj, record = null) {
        // Resolve sempre a vigência global correspondente à data do registro (suporta vigência retroativa, atual e futura)
        const baseCfg = this.timesheetConfig || {};
        const targetDate = record?.date || this.getLocalDateISO();
        const effectiveGlobal = this.pickEffectiveGlobalRuleForDate(targetDate);
        const cfg = effectiveGlobal ? { ...baseCfg, ...effectiveGlobal } : baseCfg;

        const effectiveUser = userObj;

        const defaultWeekdayMinutes = this.hoursValueToMinutes(cfg.defaultWeekdayHours, 8 * 60);
        const defaultSaturdayMinutes = this.hoursValueToMinutes(cfg.defaultSaturdayHours, 4 * 60);
        const weekdayMinutes = (effectiveUser && effectiveUser.weekdayHours !== undefined && effectiveUser.weekdayHours !== null && effectiveUser.weekdayHours !== '')
            ? this.hoursValueToMinutes(effectiveUser.weekdayHours, defaultWeekdayMinutes) : defaultWeekdayMinutes;
        const saturdayMinutes = (effectiveUser && effectiveUser.saturdayHours !== undefined && effectiveUser.saturdayHours !== null && effectiveUser.saturdayHours !== '')
            ? this.hoursValueToMinutes(effectiveUser.saturdayHours, defaultSaturdayMinutes) : defaultSaturdayMinutes;
        const salary = (effectiveUser && effectiveUser.salary) ? parseFloat(effectiveUser.salary) : 0;
        const customHourly = (effectiveUser && effectiveUser.hourlyRate) ? parseFloat(effectiveUser.hourlyRate) : 0;
        const monthlyDivisor = parseFloat(cfg.monthlyDivisor) || 220;
        const baseHourlyRate = customHourly > 0 ? customHourly : (salary > 0 ? salary / monthlyDivisor : 0);
        const overtimePercent = (effectiveUser && effectiveUser.overtimePercent !== undefined && effectiveUser.overtimePercent !== null && effectiveUser.overtimePercent !== '')
            ? parseFloat(effectiveUser.overtimePercent) : (parseFloat(cfg.defaultOvertimePercent) ?? 50);
        const sundayPercent = parseFloat(cfg.sundayOvertimePercent) ?? 100;
        const toleranceMinutes = parseInt(cfg.toleranceMinutes ?? 10, 10) || 0;

        return {
            weekdayMinutes,
            saturdayMinutes,
            weekdayHours: weekdayMinutes / 60,
            saturdayHours: saturdayMinutes / 60,
            monthlyDivisor,
            salary,
            baseHourlyRate,
            overtimePercent,
            sundayPercent,
            toleranceMinutes
        };
    },

    buildFolgaNumberMap(records) {
        const map = {};
        if (!Array.isArray(records) || records.length === 0) return map;
        const folgas = records
            .filter(r => r && r.statusNote === 'folga')
            .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
        const countByUser = {};
        folgas.forEach(r => {
            const uid = r.userId || '_default';
            countByUser[uid] = (countByUser[uid] || 0) + 1;
            const key = r.id || `${uid}_${r.date}`;
            map[key] = countByUser[uid];
        });
        return map;
    },

    getStatusDisplayLabel(rec, metrics, folgaMap = {}) {
        const key = rec?.id || `${rec?.userId || '_default'}_${rec?.date || ''}`;
        if (metrics.statusNote === 'folga') {
            const num = folgaMap[key];
            return num ? `${num}ª Folga` : 'Folga';
        }
        if (metrics.statusNote === 'domingo') return 'Domingo';
        if (metrics.statusNote === 'falta') return 'Falta';
        if (metrics.statusNote === 'atestado') return 'Atestado';
        if (metrics.statusNote === 'feriado') return 'Feriado';
        if (metrics.incomplete) return 'Incompleto';
        return 'Normal';
    },

    calculateDayMetrics(record, userObj) {
        const rates = this.getUserTimesheetRates(userObj, record);
        const statusNote = record.statusNote || 'normal';

        let dayOfWeek = 1;
        if (record.date) {
            const [y, m, d] = record.date.split('-').map(Number);
            dayOfWeek = new Date(y, m - 1, d).getDay(); // 0=Dom, 6=Sab
        }

        let expectedMinutes = rates.weekdayMinutes;
        let isHolidayOrSunday = false;
        if (dayOfWeek === 6) {
            expectedMinutes = rates.saturdayMinutes;
        } else if (dayOfWeek === 0 || statusNote === 'domingo' || statusNote === 'feriado') {
            expectedMinutes = 0;
            isHolidayOrSunday = true;
        }
        if (statusNote === 'folga' || statusNote === 'atestado' || statusNote === 'domingo' || statusNote === 'feriado') {
            expectedMinutes = 0;
        }

        const punches = this.getRecordPunches(record);
        let workedMinutes = 0;
        let incomplete = false;

        if (punches.length > 0) {
            for (let i = 0; i < punches.length; i += 2) {
                const pIn = punches[i];
                const pOut = punches[i + 1];
                const mIn = pIn ? this.parseTimeToMinutes(pIn.time) : null;
                const mOut = pOut ? this.parseTimeToMinutes(pOut.time) : null;
                if (mIn !== null && mOut !== null) {
                    workedMinutes += Math.max(0, mOut - mIn);
                } else {
                    incomplete = true;
                }
            }
        }

        let overtimeMinutes = 0;
        let deficitMinutes = 0;

        if (statusNote === 'falta') {
            deficitMinutes = expectedMinutes;
        } else if (!incomplete && workedMinutes > 0) {
            const diff = workedMinutes - expectedMinutes;
            if (isHolidayOrSunday) {
                overtimeMinutes = workedMinutes;
            } else if (Math.abs(diff) > rates.toleranceMinutes) {
                if (diff > 0) overtimeMinutes = diff;
                else deficitMinutes = Math.abs(diff);
            }
        }

        const appliedPercent = isHolidayOrSunday ? rates.sundayPercent : rates.overtimePercent;
        const overtimeValue = (overtimeMinutes / 60) * rates.baseHourlyRate * (1 + appliedPercent / 100);

        return {
            workedMinutes,
            expectedMinutes,
            overtimeMinutes,
            deficitMinutes,
            overtimeValue,
            appliedPercent,
            incomplete,
            isHolidayOrSunday,
            dayOfWeek,
            statusNote
        };
    },

    renderMyTimesheetTable(records) {
        const tbody = document.getElementById('ts-my-tbody');
        if (!tbody) return;

        let totalWorked = 0;
        let totalOvertime = 0;
        let totalDeficit = 0;

        if (!records || records.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--text-muted); padding:28px;">Nenhum registro de ponto encontrado neste mês.</td></tr>';
        } else {
            tbody.innerHTML = '';
            const folgaMap = this.buildFolgaNumberMap(records);
            records.forEach(rec => {
                const m = this.calculateDayMetrics(rec, this.currentUserProfile);
                totalWorked += m.workedMinutes;
                totalOvertime += m.overtimeMinutes;
                totalDeficit += m.deficitMinutes;

                const [y, mo, d] = (rec.date || '').split('-');
                const dateLabel = d ? `${d}/${mo}/${y}` : rec.date;
                const weekNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
                const weekBadge = weekNames[m.dayOfWeek] || '';
                const statusLabel = this.getStatusDisplayLabel(rec, m, folgaMap);

                let statusBadge = '<span style="background:#ECFDF5; color:#059669; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:600;">Normal</span>';
                if (m.statusNote === 'falta') statusBadge = '<span style="background:#FEE2E2; color:#DC2626; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:600;">Falta</span>';
                else if (m.statusNote === 'folga') statusBadge = `<span style="background:#E0F2FE; color:#0284C7; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:600;">${statusLabel}</span>`;
                else if (m.statusNote === 'domingo') statusBadge = '<span style="background:#F1F5F9; color:#475569; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:600;">Domingo</span>';
                else if (m.statusNote === 'atestado') statusBadge = '<span style="background:#F3E8FF; color:#7C3AED; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:600;">Atestado</span>';
                else if (m.statusNote === 'feriado') statusBadge = '<span style="background:#DBEAFE; color:#1D4ED8; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:600;">Feriado</span>';
                else if (m.incomplete) statusBadge = '<span style="background:#FEF3C7; color:#D97706; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:600;">Incompleto</span>';

                const diffColor = m.overtimeMinutes > 0 ? '#10B981' : (m.deficitMinutes > 0 ? '#EF4444' : 'var(--text-muted)');
                const diffWeight = (m.overtimeMinutes > 0 || m.deficitMinutes > 0) ? '700' : '400';
                const diffText = m.overtimeMinutes > 0
                    ? `+${this.formatMinutes(m.overtimeMinutes)}`
                    : (m.deficitMinutes > 0 ? `-${this.formatMinutes(m.deficitMinutes)}` : '-');

                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td><strong>${dateLabel}</strong> <small style="color:var(--text-muted);">(${weekBadge})</small></td>
                    <td>${this.formatPunchesHtml(rec)}</td>
                    <td><strong>${this.formatMinutes(m.workedMinutes)}</strong></td>
                    <td style="color:${diffColor}; font-weight:${diffWeight};">${diffText}</td>
                    <td>${statusBadge}${rec.editReason ? `<div style="font-size:10px; color:var(--text-muted); margin-top:2px;"><i class="fas fa-pen"></i> ${rec.editReason}</div>` : ''}</td>
                `;
                tbody.appendChild(tr);
            });
        }

        const displayOvertime = this.timesheetConfig?.compensateDeficits !== false
            ? Math.max(0, totalOvertime - totalDeficit)
            : totalOvertime;
        const setEl = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        setEl('ts-my-total-worked', this.formatMinutes(totalWorked));
        setEl('ts-my-total-overtime', this.formatMinutes(displayOvertime, true));
        setEl('ts-my-total-balance', this.formatMinutes(totalOvertime - totalDeficit, true));
    },

    // --- FOLHA DA EQUIPE (ADMIN / GERENTE AUTORIZADO) ---

    async loadTeamTimesheet() {
        if (!db || !this.canCurrentUserViewTeamTimesheet()) return;

        const startInput = document.getElementById('ts-team-start');
        const endInput = document.getElementById('ts-team-end');
        const now = new Date();
        const defaultStart = `${this.getLocalMonthISO(now)}-01`;
        const defaultEnd = this.getLocalDateISO(new Date(now.getFullYear(), now.getMonth() + 1, 0));

        const startDate = (startInput && startInput.value) ? startInput.value : defaultStart;
        const endDate = (endInput && endInput.value) ? endInput.value : defaultEnd;
        if (startInput && !startInput.value) startInput.value = startDate;
        if (endInput && !endInput.value) endInput.value = endDate;

        const users = await this.ensureTimesheetUsersLoaded();
        const role = this.currentUserProfile?.role;
        const myStore = this.currentUserProfile?.storeId || 'loja_1';

        // Popular dropdown de colaboradores se necessário
        const userSelect = document.getElementById('ts-team-user');
        const storeSelect = document.getElementById('ts-team-store');
        const selectedStore = role === 'admin' ? (storeSelect ? storeSelect.value : 'all') : myStore;

        if (userSelect) {
            const prevVal = userSelect.value || 'all';
            userSelect.innerHTML = '<option value="all">Todos os Colaboradores</option>';
            users
                .filter(u => selectedStore === 'all' || u.storeId === selectedStore)
                .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
                .forEach(u => {
                    const opt = document.createElement('option');
                    opt.value = u.id;
                    opt.textContent = u.name || u.email;
                    userSelect.appendChild(opt);
                });
            if ([...userSelect.options].some(o => o.value === prevVal)) {
                userSelect.value = prevVal;
            }
        }

        const selectedUserId = userSelect ? userSelect.value : 'all';

        try {
            let query = db.collection('time_records');
            if (startDate && endDate) {
                query = query.where('date', '>=', startDate).where('date', '<=', endDate);
            } else if (startDate) {
                query = query.where('date', '>=', startDate);
            } else if (endDate) {
                query = query.where('date', '<=', endDate);
            }

            const snap = await query.get();

            let records = [];
            snap.forEach(doc => records.push({ id: doc.id, ...doc.data() }));

            // Filtragem por loja e usuário
            records = records.filter(r => {
                const userObj = users.find(u => u.id === r.userId);
                const rStore = userObj?.storeId || r.storeId || 'loja_1';
                if (selectedStore !== 'all' && rStore !== selectedStore) return false;
                if (selectedUserId !== 'all' && r.userId !== selectedUserId) return false;
                return true;
            });

            records.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (a.userName || '').localeCompare(b.userName || ''));
            this.timesheetRecords = records;

            this.renderTeamTimesheetDashboard(records, users, selectedStore, selectedUserId);
        } catch (e) {
            console.error('Erro ao carregar folha da equipe:', e);
            if (typeof this.showToast === 'function') this.showToast('Erro ao carregar folha de ponto da equipe.', 'error');
        }
    },

    computeUserPeriodTotals(agg, userObj) {
        const compensate = this.timesheetConfig?.compensateDeficits !== false;
        if (!compensate || !(agg.deficit > 0)) {
            return {
                netOvertime: agg.overtime,
                payableOvertimeValue: agg.rawOvertimeValue
            };
        }

        // Quando há itens diários com suas próprias regras congeladas, compensa respeitando a taxa exata de cada dia
        if (Array.isArray(agg.overtimeItems) && agg.overtimeItems.length > 0) {
            let remDeficit = agg.deficit || 0;
            const normalItems = agg.overtimeItems
                .filter(it => !it.isHolidayOrSunday)
                .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
            const sundayItems = agg.overtimeItems
                .filter(it => it.isHolidayOrSunday)
                .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

            let netOvertime = 0;
            let payableOvertimeValue = 0;

            const applyList = (list) => {
                list.forEach(it => {
                    const offset = Math.min(it.minutes, remDeficit);
                    remDeficit -= offset;
                    const kept = it.minutes - offset;
                    if (kept > 0) {
                        netOvertime += kept;
                        payableOvertimeValue += kept * it.ratePerMinute;
                    }
                });
            };

            applyList(normalItems);
            applyList(sundayItems);
            return { netOvertime, payableOvertimeValue };
        }

        const rates = this.getUserTimesheetRates(userObj);
        const normalOt = agg.normalOvertime || 0;
        const sundayOt = agg.sundayOvertime || 0;
        const deficit = agg.deficit || 0;

        const netNormalOt = Math.max(0, normalOt - deficit);
        const remDeficit = Math.max(0, deficit - normalOt);
        const netSundayOt = Math.max(0, sundayOt - remDeficit);

        const normalVal = (netNormalOt / 60) * rates.baseHourlyRate * (1 + rates.overtimePercent / 100);
        const sundayVal = (netSundayOt / 60) * rates.baseHourlyRate * (1 + rates.sundayPercent / 100);

        return {
            netOvertime: netNormalOt + netSundayOt,
            payableOvertimeValue: normalVal + sundayVal
        };
    },

    renderTeamTimesheetDashboard(records, users, selectedStore, selectedUserId) {
        const showValues = this.canCurrentUserSeeTimesheetValues();
        const isAdmin = this.currentUserProfile?.role === 'admin';
        const folgaMap = this.buildFolgaNumberMap(records);

        // Controla exibição da coluna/card de valores R$
        const valCard = document.getElementById('ts-kpi-value-card');
        if (valCard) valCard.style.display = showValues ? 'flex' : 'none';
        document.querySelectorAll('.ts-value-col').forEach(el => {
            el.style.display = showValues ? '' : 'none';
        });

        // Agregação por colaborador
        const byUser = {};
        let grandWorked = 0;
        let grandOvertime = 0;
        let grandDeficit = 0;
        let grandOvertimeValue = 0;

        records.forEach(rec => {
            const userObj = users.find(u => u.id === rec.userId) || { id: rec.userId, name: rec.userName, storeId: rec.storeId };
            const m = this.calculateDayMetrics(rec, userObj);

            grandWorked += m.workedMinutes;
            grandDeficit += m.deficitMinutes;

            if (!byUser[rec.userId]) {
                byUser[rec.userId] = {
                    userId: rec.userId,
                    userObj,
                    userName: userObj.name || rec.userName || 'Sem nome',
                    storeId: userObj.storeId || rec.storeId || 'loja_1',
                    days: 0,
                    worked: 0,
                    overtime: 0,
                    normalOvertime: 0,
                    sundayOvertime: 0,
                    deficit: 0,
                    rawOvertimeValue: 0,
                    overtimeItems: [],
                    overtimeValue: 0,
                    netOvertime: 0,
                    incompleteDays: 0
                };
            }
            const agg = byUser[rec.userId];
            agg.days += 1;
            agg.worked += m.workedMinutes;
            agg.overtime += m.overtimeMinutes;
            if (m.isHolidayOrSunday) agg.sundayOvertime += m.overtimeMinutes;
            else agg.normalOvertime += m.overtimeMinutes;
            agg.deficit += m.deficitMinutes;
            agg.rawOvertimeValue += m.overtimeValue;
            if (m.overtimeMinutes > 0) {
                agg.overtimeItems.push({
                    date: rec.date || '',
                    minutes: m.overtimeMinutes,
                    ratePerMinute: m.overtimeValue / m.overtimeMinutes,
                    isHolidayOrSunday: m.isHolidayOrSunday
                });
            }
            if (m.incomplete) agg.incompleteDays += 1;
        });

        Object.values(byUser).forEach(agg => {
            const periodTotals = this.computeUserPeriodTotals(agg, agg.userObj);
            agg.netOvertime = periodTotals.netOvertime;
            agg.overtimeValue = periodTotals.payableOvertimeValue;
            grandOvertime += agg.netOvertime;
            grandOvertimeValue += agg.overtimeValue;
        });

        // KPIs
        const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
        setTxt('ts-kpi-worked', this.formatMinutes(grandWorked));
        setTxt('ts-kpi-overtime', this.formatMinutes(grandOvertime, true));
        setTxt('ts-kpi-deficit', this.formatMinutes(grandDeficit));
        setTxt('ts-kpi-overtime-value', `R$ ${grandOvertimeValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

        // Tabela Resumo por Colaborador
        const summaryBody = document.getElementById('ts-team-summary-body');
        if (summaryBody) {
            const summaryList = Object.values(byUser).sort((a, b) => a.userName.localeCompare(b.userName));
            if (summaryList.length === 0) {
                summaryBody.innerHTML = `<tr><td colspan="${showValues ? 8 : 7}" style="text-align:center; color:var(--text-muted); padding:24px;">Nenhum registro de ponto para os filtros selecionados.</td></tr>`;
            } else {
                summaryBody.innerHTML = '';
                summaryList.forEach(item => {
                    const balance = item.overtime - item.deficit;
                    const storeLabel = item.storeId === 'loja_2' ? 'Loja 2' : (item.storeId === 'all' ? 'Global' : 'Loja 1');
                    const tr = document.createElement('tr');
                    tr.innerHTML = `
                        <td>
                            <strong>${item.userName}</strong>
                            ${item.incompleteDays > 0 ? `<span style="margin-left:6px; background:#FEF3C7; color:#B45309; padding:2px 6px; border-radius:4px; font-size:10px; font-weight:600;" title="Dias com marcação incompleta">${item.incompleteDays} pend.</span>` : ''}
                        </td>
                        <td>${storeLabel}</td>
                        <td style="text-align:center;">${item.days}</td>
                        <td><strong>${this.formatMinutes(item.worked)}</strong></td>
                        <td style="color:#10B981; font-weight:700;">${item.overtime > 0 ? '+' + this.formatMinutes(item.overtime) : '00h 00m'}</td>
                        <td style="color:${item.deficit > 0 ? '#EF4444' : 'var(--text-muted)'};">${item.deficit > 0 ? '-' + this.formatMinutes(item.deficit) : '00h 00m'}</td>
                        <td style="font-weight:700; color:${balance >= 0 ? '#10B981' : '#EF4444'};">${this.formatMinutes(balance, true)}</td>
                        <td class="ts-value-col" style="${showValues ? '' : 'display:none;'} font-weight:700; color:var(--primary);">R$ ${item.overtimeValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    `;
                    summaryBody.appendChild(tr);
                });
            }
        }

        // Tabela Detalhada Dia a Dia
        const detailBody = document.getElementById('ts-team-detail-body');
        if (detailBody) {
            if (records.length === 0) {
                detailBody.innerHTML = `<tr><td colspan="${showValues ? 7 : 6}" style="text-align:center; color:var(--text-muted); padding:24px;">Sem lançamentos detalhados neste período.</td></tr>`;
            } else {
                detailBody.innerHTML = '';
                const weekNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
                records.forEach(rec => {
                    const userObj = users.find(u => u.id === rec.userId) || { id: rec.userId, name: rec.userName };
                    const m = this.calculateDayMetrics(rec, userObj);
                    const [y, mo, d] = (rec.date || '').split('-');
                    const dateLabel = d ? `${d}/${mo}/${y}` : rec.date;
                    const statusLabel = this.getStatusDisplayLabel(rec, m, folgaMap);

                    let statusBadge = '<span style="background:#ECFDF5; color:#059669; padding:3px 7px; border-radius:4px; font-size:11px; font-weight:600;">Normal</span>';
                    if (m.statusNote === 'falta') statusBadge = '<span style="background:#FEE2E2; color:#DC2626; padding:3px 7px; border-radius:4px; font-size:11px; font-weight:600;">Falta</span>';
                    else if (m.statusNote === 'folga') statusBadge = `<span style="background:#E0F2FE; color:#0284C7; padding:3px 7px; border-radius:4px; font-size:11px; font-weight:600;">${statusLabel}</span>`;
                    else if (m.statusNote === 'domingo') statusBadge = '<span style="background:#F1F5F9; color:#475569; padding:3px 7px; border-radius:4px; font-size:11px; font-weight:600;">Domingo</span>';
                    else if (m.statusNote === 'atestado') statusBadge = '<span style="background:#F3E8FF; color:#7C3AED; padding:3px 7px; border-radius:4px; font-size:11px; font-weight:600;">Atestado</span>';
                    else if (m.statusNote === 'feriado') statusBadge = '<span style="background:#DBEAFE; color:#1D4ED8; padding:3px 7px; border-radius:4px; font-size:11px; font-weight:600;">Feriado</span>';
                    else if (m.incomplete) statusBadge = '<span style="background:#FEF3C7; color:#D97706; padding:3px 7px; border-radius:4px; font-size:11px; font-weight:600;">Incompleto</span>';

                    const diffColor = m.overtimeMinutes > 0 ? '#10B981' : (m.deficitMinutes > 0 ? '#EF4444' : 'var(--text-muted)');
                    const diffWeight = (m.overtimeMinutes > 0 || m.deficitMinutes > 0) ? '700' : '400';
                    const diffHtml = m.overtimeMinutes > 0
                        ? `+${this.formatMinutes(m.overtimeMinutes)} <small>(${m.appliedPercent}%)</small>`
                        : (m.deficitMinutes > 0 ? `-${this.formatMinutes(m.deficitMinutes)}` : '-');

                    const tr = document.createElement('tr');
                    tr.innerHTML = `
                        <td><strong>${dateLabel}</strong> <small style="color:var(--text-muted);">(${weekNames[m.dayOfWeek] || ''})</small></td>
                        <td><strong>${userObj.name || rec.userName || '-'}</strong></td>
                        <td>${this.formatPunchesHtml(rec)}</td>
                        <td><strong>${this.formatMinutes(m.workedMinutes)}</strong></td>
                        <td style="color:${diffColor}; font-weight:${diffWeight};">
                            ${diffHtml}
                        </td>
                        <td class="ts-value-col" style="${showValues ? '' : 'display:none;'} font-weight:600; color:var(--primary);">
                            ${m.overtimeValue > 0 ? `R$ ${m.overtimeValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}
                        </td>
                        <td>
                            <div style="display:flex; align-items:center; gap:6px; justify-content:space-between;">
                                <div>
                                    ${statusBadge}
                                    ${rec.editReason ? `<div style="font-size:10px; color:var(--text-muted); margin-top:2px;" title="${rec.editReason}"><i class="fas fa-pen"></i> ${rec.editReason}</div>` : ''}
                                </div>
                                ${isAdmin ? `<button class="btn-icon" style="color:#3B82F6;" onclick="app.openEditTimesheetModal('${rec.id}')" title="Ajustar Batida"><i class="fas fa-edit"></i></button>` : ''}
                            </div>
                        </td>
                    `;
                    detailBody.appendChild(tr);
                });
            }
        }
    },

    // --- AJUSTE MANUAL DE BATIDA (SOMENTE ADMIN) ---

    async openEditTimesheetModal(recordId = null, defaultStatus = 'normal') {
        if (this.currentUserProfile?.role !== 'admin') return;
        const overlay = document.getElementById('timesheet-edit-overlay');
        if (!overlay) return;

        const users = await this.ensureTimesheetUsersLoaded();
        const userSelect = document.getElementById('ts-edit-user');
        if (userSelect) {
            userSelect.innerHTML = '';
            users.sort((a, b) => (a.name || '').localeCompare(b.name || '')).forEach(u => {
                const opt = document.createElement('option');
                opt.value = u.id;
                opt.textContent = u.name || u.email;
                userSelect.appendChild(opt);
            });
        }

        const rec = recordId ? this.timesheetRecords.find(r => r.id === recordId) : null;
        const filterUserVal = document.getElementById('ts-team-user')?.value;
        document.getElementById('ts-edit-id').value = rec ? rec.id : '';
        if (userSelect) {
            const preferredUserId = rec ? rec.userId : (filterUserVal && filterUserVal !== 'all' ? filterUserVal : (users[0]?.id || ''));
            userSelect.value = preferredUserId;
            userSelect.disabled = !!rec;
        }
        const dateEl = document.getElementById('ts-edit-date');
        if (dateEl) {
            dateEl.value = rec ? rec.date : this.getLocalDateISO();
            dateEl.disabled = !!rec;
        }
        const existingPunches = this.getRecordPunches(rec);
        document.getElementById('ts-edit-in1').value = existingPunches[0]?.time || '';
        document.getElementById('ts-edit-out1').value = existingPunches[1]?.time || '';
        document.getElementById('ts-edit-in2').value = existingPunches[2]?.time || '';
        document.getElementById('ts-edit-out2').value = existingPunches[3]?.time || '';
        document.getElementById('ts-edit-status').value = rec?.statusNote || defaultStatus || 'normal';
        const reasonEl = document.getElementById('ts-edit-reason');
        if (reasonEl) {
            reasonEl.value = rec?.editReason || '';
            reasonEl.placeholder = (!rec && defaultStatus === 'folga')
                ? 'Ex: Folga semanal / compensatória'
                : 'Ex: Esqueceu de registrar retorno do almoço';
        }

        const btnDelete = document.getElementById('ts-edit-delete-btn');
        if (btnDelete) btnDelete.style.display = rec ? 'inline-flex' : 'none';

        overlay.classList.add('active');
    },

    closeEditTimesheetModal() {
        const overlay = document.getElementById('timesheet-edit-overlay');
        if (overlay) overlay.classList.remove('active');
    },

    async saveManualTimesheet(event) {
        if (event) event.preventDefault();
        if (this.currentUserProfile?.role !== 'admin') return;

        const userId = document.getElementById('ts-edit-user').value;
        const dateVal = document.getElementById('ts-edit-date').value;
        if (!userId || !dateVal) return;

        const users = this.teamUsersList || [];
        const userObj = users.find(u => u.id === userId);
        const docId = `${userId}_${dateVal}`;
        const statusVal = document.getElementById('ts-edit-status').value || 'normal';
        const rawReason = document.getElementById('ts-edit-reason').value.trim();

        const in1 = document.getElementById('ts-edit-in1').value || '';
        const out1 = document.getElementById('ts-edit-out1').value || '';
        const in2 = document.getElementById('ts-edit-in2').value || '';
        const out2 = document.getElementById('ts-edit-out2').value || '';

        const punches = [];
        if (in1) punches.push({ type: 'in', time: in1 });
        if (out1) punches.push({ type: 'out', time: out1 });
        if (in2) punches.push({ type: 'in', time: in2 });
        if (out2) punches.push({ type: 'out', time: out2 });

        const existingLocal = (this.timesheetRecords || []).find(r => r.id === docId) || null;
        let existingDoc = existingLocal;
        if (!existingDoc) {
            try {
                const snap = await db.collection('time_records').doc(docId).get();
                if (snap.exists) existingDoc = { id: snap.id, ...snap.data() };
            } catch (e) {}
        }

        const payload = {
            userId,
            userName: userObj?.name || 'Colaborador',
            storeId: userObj?.storeId || 'loja_1',
            date: dateVal,
            month: dateVal.substring(0, 7),
            punches,
            clockIn: in1,
            lunchOut: (in2 || out2) ? out1 : '',
            lunchIn: in2,
            clockOut: out2 || out1,
            statusNote: statusVal,
            editReason: rawReason || (
                statusVal === 'folga' ? 'Folga registrada pelo Administrador' :
                statusVal === 'domingo' ? 'Domingo (Descanso Semanal)' :
                statusVal === 'feriado' ? 'Feriado' :
                'Ajuste manual pelo Administrador'
            ),
            editedBy: this.currentUserProfile?.name || 'Admin',
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        };

        // Preserva o snapshot antigo se o dia já existia; se for novo, congela a regra vigente naquela data
        if (!existingDoc || !existingDoc.appliedRules) {
            const refRecord = existingDoc ? { ...existingDoc, date: dateVal, punches } : { date: dateVal, punches, createdAt: new Date().toISOString() };
            payload.appliedRules = this.buildAppliedRulesSnapshot(userObj, refRecord);
        }
        if (!existingDoc || !existingDoc.createdAt) {
            payload.createdAt = new Date().toISOString();
        }

        try {
            await db.collection('time_records').doc(docId).set(payload, { merge: true });
            if (typeof this.showToast === 'function') {
                this.showToast(statusVal === 'folga' ? 'Folga registrada com sucesso!' : 'Registro de ponto salvo com sucesso!', 'success');
            }
            this.closeEditTimesheetModal();
            this.loadTeamTimesheet();
        } catch (e) {
            console.error('Erro ao salvar ajuste de ponto:', e);
            if (typeof this.showToast === 'function') this.showToast('Erro ao salvar ajuste: ' + e.message, 'error');
        }
    },

    async deleteManualTimesheet() {
        const docId = document.getElementById('ts-edit-id').value;
        if (!docId || this.currentUserProfile?.role !== 'admin') return;
        this.confirmAction(
            'Excluir Registro de Ponto',
            'Tem certeza que deseja excluir este registro de ponto?',
            async () => {
                try {
                    await db.collection('time_records').doc(docId).delete();
                    if (typeof this.showToast === 'function') this.showToast('Registro excluído.', 'success');
                    this.closeEditTimesheetModal();
                    this.loadTeamTimesheet();
                } catch (e) {
                    if (typeof this.showToast === 'function') this.showToast('Erro ao excluir: ' + e.message, 'error');
                }
            }
        );
    },

    // --- CONFIGURAÇÕES GLOBAIS E POR COLABORADOR (SOMENTE ADMIN) ---

    updateTimesheetDivisorInfo() {
        const infoEl = document.getElementById('ts-cfg-divisor-info');
        if (!infoEl) return;
        const activeRule = this.pickEffectiveGlobalRuleForDate(this.getLocalDateISO());
        const divisor = parseFloat(activeRule?.monthlyDivisor) || parseFloat(this.timesheetConfig?.monthlyDivisor) || 220;
        const weekly = Math.round((divisor / 5) * 10) / 10;
        const weeklyStr = String(weekly).replace('.', ',');
        infoEl.innerHTML = `O cálculo da hora normal usa <strong>Salário / ${divisor}h</strong> (equivalente a <strong>${weeklyStr}h semanais</strong> na regra vigente hoje — ajustável em <em>Divisor Mensal</em> acima). Deixe os campos de jornada/adicional em branco para usar a regra geral.`;
    },

    toggleTimesheetEffectiveDateField() {
        const chk = document.getElementById('ts-cfg-use-effective-date');
        const wrap = document.getElementById('ts-cfg-effective-date-wrap');
        const dateInput = document.getElementById('ts-cfg-effective-from');
        const banner = document.getElementById('ts-cfg-editing-banner');
        const editingKey = document.getElementById('ts-cfg-editing-effective')?.value || '1970-01-01';
        const isNewDated = !!chk?.checked;

        if (wrap) wrap.style.display = isNewDated ? 'flex' : 'none';
        if (dateInput) {
            dateInput.required = isNewDated;
            if (isNewDated && !dateInput.value) {
                dateInput.value = this.getLocalDateISO();
            }
        }
        if (banner) {
            if (isNewDated) {
                banner.innerHTML = `<i class="fas fa-info-circle" style="color:#0284C7;"></i> Ao salvar, será criada/atualizada uma <strong>nova vigência</strong> a partir da data escolhida acima, preservando os dias anteriores com a regra antiga.`;
            } else {
                const label = editingKey === '1970-01-01'
                    ? '<strong>Regra Inicial</strong>'
                    : `<strong>Vigência a partir de ${this.formatISODateBR(editingKey)}</strong>`;
                banner.innerHTML = `<i class="fas fa-pen" style="color:#64748B;"></i> Editando atualmente: ${label}. Para criar uma regra nova sem mexer no passado, marque a caixa acima e escolha a data de início.`;
            }
        }
    },

    populateTimesheetConfigForm(targetEffectiveFrom = null) {
        const cfg = this.timesheetConfig || {};
        const history = this.getNormalizedGlobalRulesHistory();
        const todayISO = this.getLocalDateISO();
        const activeEntry = targetEffectiveFrom
            ? (history.find(h => h.effectiveFrom === targetEffectiveFrom) || history[history.length - 1])
            : this.pickEffectiveGlobalRuleForDate(todayISO);

        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };

        setVal('ts-cfg-editing-effective', activeEntry?.effectiveFrom || '1970-01-01');
        setVal('ts-cfg-weekday', this.hoursValueToHHMM(activeEntry?.defaultWeekdayHours ?? cfg.defaultWeekdayHours) || '08:00');
        setVal('ts-cfg-saturday', this.hoursValueToHHMM(activeEntry?.defaultSaturdayHours ?? cfg.defaultSaturdayHours) || '04:00');
        setVal('ts-cfg-monthly-divisor', activeEntry?.monthlyDivisor ?? cfg.monthlyDivisor ?? 220);
        setVal('ts-cfg-tolerance', activeEntry?.toleranceMinutes ?? cfg.toleranceMinutes ?? 10);
        setVal('ts-cfg-ot-percent', activeEntry?.defaultOvertimePercent ?? cfg.defaultOvertimePercent ?? 50);
        setVal('ts-cfg-sun-percent', activeEntry?.sundayOvertimePercent ?? cfg.sundayOvertimePercent ?? 100);
        setChk('ts-cfg-use-effective-date', false);
        setVal('ts-cfg-effective-from', todayISO);
        setChk('ts-cfg-compensate-deficits', cfg.compensateDeficits !== false);
        setChk('ts-cfg-managers-view', cfg.managersCanView !== false);
        setChk('ts-cfg-managers-values', cfg.managersCanSeeValues !== false);

        const cancelBtn = document.getElementById('ts-cfg-cancel-edit-btn');
        if (cancelBtn) cancelBtn.style.display = targetEffectiveFrom ? 'inline-flex' : 'none';

        this.toggleTimesheetEffectiveDateField();
        this.updateTimesheetDivisorInfo();
        this.renderTimesheetVigenciasList();
    },

    renderTimesheetVigenciasList() {
        const container = document.getElementById('ts-cfg-vigencias-list');
        if (!container) return;
        const history = this.getNormalizedGlobalRulesHistory();
        const todayISO = this.getLocalDateISO();
        const currentActive = this.pickEffectiveGlobalRuleForDate(todayISO);

        container.innerHTML = history.map((entry, idx) => {
            const nextEntry = history[idx + 1];
            const isBase = entry.effectiveFrom === '1970-01-01';
            const isActiveNow = currentActive && currentActive.effectiveFrom === entry.effectiveFrom;
            const isFuture = !isBase && entry.effectiveFrom > todayISO;

            let periodLabel = '';
            if (isBase) {
                periodLabel = nextEntry
                    ? `Regra Inicial (até ${this.formatISODateBR(this.shiftISODate(nextEntry.effectiveFrom, -1))})`
                    : 'Regra Inicial (todos os períodos)';
            } else if (nextEntry) {
                periodLabel = `${this.formatISODateBR(entry.effectiveFrom)} até ${this.formatISODateBR(this.shiftISODate(nextEntry.effectiveFrom, -1))}`;
            } else {
                periodLabel = `A partir de ${this.formatISODateBR(entry.effectiveFrom)}`;
            }

            let statusPill = '';
            if (isActiveNow) {
                statusPill = '<span style="background:#DCFCE7; color:#15803D; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:700;">Vigente hoje</span>';
            } else if (isFuture) {
                statusPill = '<span style="background:#FEF3C7; color:#B45309; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:700;">Agendada</span>';
            } else {
                statusPill = '<span style="background:#F1F5F9; color:#475569; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:600;">Histórico</span>';
            }

            const wd = this.hoursValueToHHMM(entry.defaultWeekdayHours) || '08:00';
            const sat = this.hoursValueToHHMM(entry.defaultSaturdayHours) || '04:00';
            const div = parseFloat(entry.monthlyDivisor) || 220;
            const weekly = String(Math.round((div / 5) * 10) / 10).replace('.', ',');

            return `
                <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:10px 14px; border:1px solid ${isActiveNow ? '#86EFAC' : 'var(--border)'}; background:${isActiveNow ? '#F0FDF4' : '#F8FAFC'}; border-radius:8px;">
                    <div style="display:flex; flex-direction:column; gap:4px;">
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <strong style="font-size:13px; color:var(--text-main);">${periodLabel}</strong>
                            ${statusPill}
                        </div>
                        <div style="font-size:12px; color:var(--text-muted);">
                            Seg–Sex: <strong>${wd}</strong> &bull; Sábado: <strong>${sat}</strong> &bull; Divisor: <strong>${div}h</strong> (${weekly}h/sem) &bull; Tol.: <strong>${entry.toleranceMinutes ?? 10}m</strong> &bull; Extra: <strong>${entry.defaultOvertimePercent ?? 50}%</strong> &bull; Dom/Fer: <strong>${entry.sundayOvertimePercent ?? 100}%</strong>
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:6px;">
                        <button type="button" class="btn-secondary" onclick="app.editTimesheetVigencia('${entry.effectiveFrom}')" style="padding:5px 10px; font-size:12px; border:1px solid var(--border); background:white; border-radius:6px; cursor:pointer;">
                            <i class="fas fa-pen" style="color:#3B82F6;"></i> Editar
                        </button>
                        ${!isBase ? `
                            <button type="button" class="btn-secondary" onclick="app.deleteTimesheetVigencia('${entry.effectiveFrom}')" style="padding:5px 10px; font-size:12px; border:1px solid #FECACA; background:#FEF2F2; color:#DC2626; border-radius:6px; cursor:pointer;">
                                <i class="fas fa-trash"></i> Excluir
                            </button>
                        ` : ''}
                    </div>
                </div>
            `;
        }).join('');
    },

    editTimesheetVigencia(effectiveFrom) {
        this.populateTimesheetConfigForm(effectiveFrom);
        const pane = document.getElementById('ts-pane-config');
        if (pane) pane.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },

    cancelEditTimesheetVigencia() {
        this.populateTimesheetConfigForm(null);
    },

    async deleteTimesheetVigencia(effectiveFrom) {
        if (this.currentUserProfile?.role !== 'admin') return;
        if (!effectiveFrom || effectiveFrom === '1970-01-01') return;

        this.confirmAction(
            'Excluir Vigência de Regra',
            `Deseja excluir a regra com vigência a partir de ${this.formatISODateBR(effectiveFrom)}? Os dias a partir dessa data passarão a usar a vigência anterior.`,
            async () => {
                const history = this.getNormalizedGlobalRulesHistory().filter(h => h.effectiveFrom !== effectiveFrom);
                const todayISO = this.getLocalDateISO();
                let active = history[0];
                for (const h of history) {
                    if (h.effectiveFrom <= todayISO) active = h;
                }
                const payload = {
                    ...this.extractGlobalCalcRules(active),
                    rulesHistory: history,
                    updatedAt: new Date().toISOString()
                };
                try {
                    await db.collection('settings').doc('timesheet_config').set(payload, { merge: true });
                    this.timesheetConfig = { ...this.timesheetConfig, ...payload };
                    this.populateTimesheetConfigForm();
                    this.renderTimesheetUsersConfigTable();
                    if (typeof this.showToast === 'function') this.showToast('Vigência excluída com sucesso!', 'success');
                } catch (e) {
                    console.error('Erro ao excluir vigência:', e);
                    if (typeof this.showToast === 'function') this.showToast('Erro ao excluir vigência: ' + e.message, 'error');
                }
            }
        );
    },

    async saveTimesheetGlobalConfig(event) {
        if (event) event.preventDefault();
        if (this.currentUserProfile?.role !== 'admin') return;

        const wdVal = document.getElementById('ts-cfg-weekday')?.value || '08:00';
        const satVal = document.getElementById('ts-cfg-saturday')?.value || '04:00';
        const divisorVal = parseFloat(document.getElementById('ts-cfg-monthly-divisor')?.value) || 220;
        const tolVal = parseInt(document.getElementById('ts-cfg-tolerance').value, 10) || 0;
        const otVal = parseFloat(document.getElementById('ts-cfg-ot-percent').value) ?? 50;
        const sunVal = parseFloat(document.getElementById('ts-cfg-sun-percent').value) ?? 100;
        const useEffectiveDate = !!document.getElementById('ts-cfg-use-effective-date')?.checked;
        const effectiveDateInput = document.getElementById('ts-cfg-effective-from')?.value || '';
        const editingEffective = document.getElementById('ts-cfg-editing-effective')?.value || '1970-01-01';
        const nowIso = new Date().toISOString();

        if (useEffectiveDate && !effectiveDateInput) {
            if (typeof this.showToast === 'function') this.showToast('Escolha a data de início da nova regra.', 'error');
            return;
        }

        const ruleData = {
            defaultWeekdayHours: wdVal,
            defaultSaturdayHours: satVal,
            monthlyDivisor: divisorVal,
            toleranceMinutes: tolVal,
            defaultOvertimePercent: otVal,
            sundayOvertimePercent: sunVal
        };

        const targetKey = useEffectiveDate ? effectiveDateInput : editingEffective;
        const history = this.getNormalizedGlobalRulesHistory();
        const existingIdx = history.findIndex(h => h.effectiveFrom === targetKey);
        const newEntry = {
            effectiveFrom: targetKey,
            changedAt: nowIso,
            ...ruleData
        };

        if (existingIdx >= 0) {
            history[existingIdx] = newEntry;
        } else {
            history.push(newEntry);
        }
        history.sort((a, b) => (a.effectiveFrom || '').localeCompare(b.effectiveFrom || ''));

        // Mantém os campos de topo sincronizados com a regra vigente na data de hoje
        const todayISO = this.getLocalDateISO();
        let activeRule = history[0];
        for (const h of history) {
            if (h.effectiveFrom <= todayISO) activeRule = h;
        }

        const newCfg = {
            ...this.extractGlobalCalcRules(activeRule),
            rulesHistory: history,
            compensateDeficits: !!document.getElementById('ts-cfg-compensate-deficits')?.checked,
            managersCanView: !!document.getElementById('ts-cfg-managers-view').checked,
            managersCanSeeValues: !!document.getElementById('ts-cfg-managers-values').checked,
            updatedAt: nowIso
        };

        try {
            await db.collection('settings').doc('timesheet_config').set(newCfg, { merge: true });
            this.timesheetConfig = { ...this.timesheetConfig, ...newCfg };
            this.populateTimesheetConfigForm();
            this.renderTimesheetUsersConfigTable();
            if (typeof this.showToast === 'function') {
                const msg = useEffectiveDate
                    ? `Nova regra salva com vigência a partir de ${this.formatISODateBR(targetKey)}!`
                    : (targetKey === '1970-01-01'
                        ? 'Regra Inicial atualizada com sucesso!'
                        : `Vigência de ${this.formatISODateBR(targetKey)} atualizada com sucesso!`);
                this.showToast(msg, 'success');
            }
        } catch (e) {
            console.error('Erro ao salvar configurações de ponto:', e);
            if (typeof this.showToast === 'function') this.showToast('Erro ao salvar regras: ' + e.message, 'error');
        }
    },

    async renderTimesheetUsersConfigTable() {
        const tbody = document.getElementById('ts-cfg-users-body');
        if (!tbody) return;
        const users = await this.ensureTimesheetUsersLoaded();
        tbody.innerHTML = '';

        const defaultWdLabel = this.hoursValueToHHMM(this.timesheetConfig?.defaultWeekdayHours) || '08:00';
        const defaultSatLabel = this.hoursValueToHHMM(this.timesheetConfig?.defaultSaturdayHours) || '04:00';

        users.sort((a, b) => (a.name || '').localeCompare(b.name || '')).forEach(u => {
            const roleLabel = u.role === 'admin' ? 'Admin' : (u.role === 'manager' ? 'Gerente' : 'Consultor');
            const storeLabel = u.storeId === 'loja_2' ? 'Loja 2' : (u.storeId === 'all' ? 'Global' : 'Loja 1');
            const salary = u.salary || '';
            const otPerc = u.overtimePercent !== undefined && u.overtimePercent !== null ? u.overtimePercent : '';
            const wdHours = this.hoursValueToHHMM(u.weekdayHours);
            const satHours = this.hoursValueToHHMM(u.saturdayHours);
            const canView = u.canViewTimesheet !== false;

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${u.name || u.email}</strong><br><small style="color:var(--text-muted);">${roleLabel} &bull; ${storeLabel}</small></td>
                <td><input type="number" id="ts-u-sal-${u.id}" value="${salary}" placeholder="Ex: 1800" step="0.01" min="0" style="width:105px; padding:6px 8px; border:1px solid var(--border); border-radius:6px; font-size:13px;"></td>
                <td><input type="number" id="ts-u-ot-${u.id}" value="${otPerc}" placeholder="${this.timesheetConfig.defaultOvertimePercent}%" step="1" min="0" style="width:72px; padding:6px 8px; border:1px solid var(--border); border-radius:6px; font-size:13px;"></td>
                <td><input type="time" id="ts-u-wd-${u.id}" value="${wdHours}" title="Em branco usa a regra geral (${defaultWdLabel})" style="width:104px; padding:6px 8px; border:1px solid var(--border); border-radius:6px; font-size:13px;"></td>
                <td><input type="time" id="ts-u-sat-${u.id}" value="${satHours}" title="Em branco usa a regra geral (${defaultSatLabel})" style="width:104px; padding:6px 8px; border:1px solid var(--border); border-radius:6px; font-size:13px;"></td>
                <td style="text-align:center;">
                    ${u.role === 'manager'
                        ? `<label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-size:12px;">
                               <input type="checkbox" id="ts-u-perm-${u.id}" ${canView ? 'checked' : ''} style="width:16px; height:16px; cursor:pointer;"> Ver Ponto
                           </label>`
                        : `<span style="font-size:11px; color:var(--text-muted);">${u.role === 'admin' ? 'Acesso Total' : 'Apenas Próprio'}</span>`
                    }
                </td>
                <td style="text-align:center;">
                    <button type="button" class="btn-primary" style="padding:6px 12px; font-size:12px;" onclick="app.saveUserTimesheetSettings('${u.id}')">
                        <i class="fas fa-save"></i> Salvar
                    </button>
                </td>
            `;
            tbody.appendChild(tr);
        });
    },

    async saveUserTimesheetSettings(userId) {
        if (this.currentUserProfile?.role !== 'admin') return;
        const salVal = document.getElementById(`ts-u-sal-${userId}`)?.value ?? '';
        const otVal = document.getElementById(`ts-u-ot-${userId}`)?.value ?? '';
        const wdVal = document.getElementById(`ts-u-wd-${userId}`)?.value ?? '';
        const satVal = document.getElementById(`ts-u-sat-${userId}`)?.value ?? '';
        const permEl = document.getElementById(`ts-u-perm-${userId}`);

        const updateData = {
            salary: salVal !== '' ? parseFloat(salVal) : null,
            overtimePercent: otVal !== '' ? parseFloat(otVal) : null,
            weekdayHours: wdVal !== '' ? wdVal : null,
            saturdayHours: satVal !== '' ? satVal : null,
            rulesHistory: null
        };
        if (permEl) {
            updateData.canViewTimesheet = !!permEl.checked;
        }

        const localUser = (this.teamUsersList || []).find(u => u.id === userId) || {};

        try {
            await db.collection('users').doc(userId).set(updateData, { merge: true });
            if (localUser && localUser.id) Object.assign(localUser, updateData);
            if (typeof this.showToast === 'function') {
                this.showToast('Parâmetros do colaborador salvos!', 'success');
            }
        } catch (e) {
            console.error('Erro ao salvar parâmetros do colaborador:', e);
            if (typeof this.showToast === 'function') this.showToast('Erro ao salvar: ' + e.message, 'error');
        }
    },

    // --- EXPORTAÇÃO CSV E IMPRESSÃO ---

    exportTimesheetCSV() {
        const records = this.timesheetRecords || [];
        if (records.length === 0) {
            if (typeof this.showToast === 'function') this.showToast('Nenhum dado para exportar.', 'error');
            return;
        }
        const showValues = this.canCurrentUserSeeTimesheetValues();
        const users = this.teamUsersList || [];
        const folgaMap = this.buildFolgaNumberMap(records);
        const headers = ['Data', 'Colaborador', 'Marcacoes', 'Trabalhado', 'Extra / Debito', 'Situacao'];
        if (showValues) headers.push('Valor H. Extra (R$)');

        const rows = [headers.join(';')];
        records.forEach(rec => {
            const u = users.find(x => x.id === rec.userId) || { id: rec.userId, name: rec.userName };
            const m = this.calculateDayMetrics(rec, u);
            const statusLabel = this.getStatusDisplayLabel(rec, m, folgaMap);
            const diffCsv = m.overtimeMinutes > 0
                ? `+${this.formatMinutes(m.overtimeMinutes)}`
                : (m.deficitMinutes > 0 ? `-${this.formatMinutes(m.deficitMinutes)}` : '00h 00m');
            const cols = [
                rec.date || '',
                `"${(u.name || rec.userName || '').replace(/"/g, '""')}"`,
                `"${this.formatPunchesText(rec)}"`,
                this.formatMinutes(m.workedMinutes),
                diffCsv,
                `"${statusLabel}"`
            ];
            if (showValues) cols.push(m.overtimeValue.toFixed(2).replace('.', ','));
            rows.push(cols.join(';'));
        });

        const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const sVal = document.getElementById('ts-team-start')?.value || this.getLocalMonthISO();
        const eVal = document.getElementById('ts-team-end')?.value || '';
        a.href = url;
        a.download = `folha_ponto_${sVal}${eVal ? '_a_' + eVal : ''}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    },

    openPrintTimesheetModal() {
        const overlay = document.getElementById('timesheet-print-overlay');
        if (!overlay) {
            this.printTimesheetReport('asc');
            return;
        }
        const records = this.timesheetRecords || [];
        const sVal = document.getElementById('ts-team-start')?.value || '';
        const eVal = document.getElementById('ts-team-end')?.value || '';
        const periodTxt = (sVal && eVal) ? `${sVal.split('-').reverse().join('/')} até ${eVal.split('-').reverse().join('/')}` : this.getLocalMonthISO();
        const summaryEl = document.getElementById('ts-print-summary-text');
        if (summaryEl) {
            summaryEl.innerHTML = `Período: <strong>${periodTxt}</strong> (${records.length} registro(s)). Escolha a ordem das datas para impressão:`;
        }
        overlay.classList.add('active');
    },

    closePrintTimesheetModal() {
        const overlay = document.getElementById('timesheet-print-overlay');
        if (overlay) overlay.classList.remove('active');
    },

    confirmPrintTimesheetReport() {
        const selected = document.querySelector('input[name="ts-print-order"]:checked')?.value || 'asc';
        this.closePrintTimesheetModal();
        this.printTimesheetReport(selected);
    },

    printTimesheetReport(sortOrder = 'asc') {
        const rawRecords = this.timesheetRecords || [];
        const users = this.teamUsersList || [];
        const showValues = this.canCurrentUserSeeTimesheetValues();
        const sVal = document.getElementById('ts-team-start')?.value || '';
        const eVal = document.getElementById('ts-team-end')?.value || '';
        const monthVal = (sVal && eVal) ? `${sVal.split('-').reverse().join('/')} até ${eVal.split('-').reverse().join('/')}` : this.getLocalMonthISO();

        // Numera folgas semanais sempre em ordem cronológica real (1ª Folga = data mais antiga)
        // e soma também os domingos ("Folga Domingo") no Total de Folgas do rodapé
        const folgaMap = this.buildFolgaNumberMap(rawRecords);
        const totalFolgasSemanais = Object.keys(folgaMap).length;
        const totalDomingos = rawRecords.filter(r => r && r.statusNote === 'domingo').length;
        const totalFolgas = totalFolgasSemanais + totalDomingos;
        let totalFolgasDetail = '';
        if (totalDomingos > 0 && totalFolgasSemanais > 0) {
            totalFolgasDetail = ` (${totalFolgasSemanais} ${totalFolgasSemanais === 1 ? 'semanal' : 'semanais'} + ${totalDomingos} ${totalDomingos === 1 ? 'domingo' : 'domingos'})`;
        } else if (totalDomingos > 0) {
            totalFolgasDetail = ` (${totalDomingos} ${totalDomingos === 1 ? 'domingo' : 'domingos'})`;
        }

        const records = [...rawRecords].sort((a, b) => {
            const cmp = sortOrder === 'desc'
                ? (b.date || '').localeCompare(a.date || '')
                : (a.date || '').localeCompare(b.date || '');
            if (cmp !== 0) return cmp;
            return (a.userName || '').localeCompare(b.userName || '');
        });

        let rowsHtml = '';
        let totalWorked = 0, totalOt = 0, totalDeficit = 0, totalVal = 0;
        const byUserPrint = {};

        records.forEach(rec => {
            const u = users.find(x => x.id === rec.userId) || { id: rec.userId, name: rec.userName };
            const m = this.calculateDayMetrics(rec, u);
            totalWorked += m.workedMinutes;
            totalDeficit += m.deficitMinutes;

            if (!byUserPrint[rec.userId]) {
                byUserPrint[rec.userId] = { userObj: u, overtime: 0, normalOvertime: 0, sundayOvertime: 0, deficit: 0, rawOvertimeValue: 0, overtimeItems: [] };
            }
            const agg = byUserPrint[rec.userId];
            agg.overtime += m.overtimeMinutes;
            if (m.isHolidayOrSunday) agg.sundayOvertime += m.overtimeMinutes;
            else agg.normalOvertime += m.overtimeMinutes;
            agg.deficit += m.deficitMinutes;
            agg.rawOvertimeValue += m.overtimeValue;
            if (m.overtimeMinutes > 0) {
                agg.overtimeItems.push({
                    date: rec.date || '',
                    minutes: m.overtimeMinutes,
                    ratePerMinute: m.overtimeValue / m.overtimeMinutes,
                    isHolidayOrSunday: m.isHolidayOrSunday
                });
            }

            const [y, mo, d] = (rec.date || '').split('-');
            const statusLabel = this.getStatusDisplayLabel(rec, m, folgaMap);
            const isFolga = m.statusNote === 'folga';
            const isDomingo = m.statusNote === 'domingo';
            const isFeriado = m.statusNote === 'feriado';
            const punchesTxt = this.formatPunchesText(rec);
            const rowStyle = isFolga
                ? 'background: #F0F9FF;'
                : (isDomingo ? 'background: #F8FAFC;' : (isFeriado ? 'background: #EFF6FF;' : ''));
            const statusCellHtml = isFolga
                ? `<strong style="color:#0369A1;">${statusLabel}</strong>`
                : (isDomingo
                    ? '<strong style="color:#475569;">Domingo</strong>'
                    : (m.statusNote === 'falta'
                        ? '<strong style="color:#DC2626;">Falta</strong>'
                        : (m.statusNote === 'atestado'
                            ? '<strong style="color:#7C3AED;">Atestado</strong>'
                            : (isFeriado
                                ? '<strong style="color:#1D4ED8;">Feriado</strong>'
                                : statusLabel))));
            const punchesCellHtml = punchesTxt !== '-'
                ? punchesTxt
                : (isFolga
                    ? `<strong style="color:#0369A1;">${statusLabel}</strong>`
                    : (isDomingo
                        ? '<strong style="color:#475569;">Domingo</strong>'
                        : (isFeriado ? '<strong style="color:#1D4ED8;">Feriado</strong>' : '-')));

            const printDiffHtml = m.overtimeMinutes > 0
                ? `<strong style="color:#059669;">+${this.formatMinutes(m.overtimeMinutes)}</strong>`
                : (m.deficitMinutes > 0 ? `<strong style="color:#DC2626;">-${this.formatMinutes(m.deficitMinutes)}</strong>` : '-');

            rowsHtml += `
                <tr style="${rowStyle}">
                    <td>${d ? `${d}/${mo}/${y}` : rec.date}</td>
                    <td>${u.name || rec.userName || '-'}</td>
                    <td>${punchesCellHtml}</td>
                    <td>${this.formatMinutes(m.workedMinutes)}</td>
                    <td>${printDiffHtml}</td>
                    ${showValues ? `<td>R$ ${m.overtimeValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>` : ''}
                    <td>${statusCellHtml}</td>
                </tr>
            `;
        });

        Object.values(byUserPrint).forEach(agg => {
            const t = this.computeUserPeriodTotals(agg, agg.userObj);
            totalOt += t.netOvertime;
            totalVal += t.payableOvertimeValue;
        });

        const orderLabel = sortOrder === 'desc' ? 'Ordem Decrescente' : 'Ordem Crescente';
        const win = window.open('', '_blank');
        if (!win) return;
        win.document.write(`
            <!DOCTYPE html>
            <html lang="pt-BR">
            <head>
                <meta charset="UTF-8">
                <title>Espelho de Ponto - ${monthVal}</title>
                <style>
                    body { font-family: Arial, sans-serif; padding: 24px; color: #1E293B; }
                    h2 { margin: 0 0 4px 0; }
                    p { margin: 0 0 16px 0; color: #64748B; font-size: 13px; }
                    table { width: 100%; border-collapse: collapse; font-size: 12px; }
                    th, td { border: 1px solid #CBD5E1; padding: 8px; text-align: left; }
                    th { background: #F1F5F9; }
                    .totals { margin-top: 16px; font-size: 14px; display: flex; flex-wrap: wrap; gap: 24px; font-weight: bold; }
                </style>
            </head>
            <body>
                <h2>Espelho de Ponto Mensal</h2>
                <p>Competência: ${monthVal} &bull; ${orderLabel} &bull; Gerado em ${new Date().toLocaleString('pt-BR')}</p>
                <table>
                    <thead>
                        <tr>
                            <th>Data</th><th>Colaborador</th><th>Marcações (Entrada / Saída)</th><th>Trabalhado</th><th>Extra / Débito</th>
                            ${showValues ? '<th>Valor H. Extra</th>' : ''}
                            <th>Situação</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml || `<tr><td colspan="${showValues ? 7 : 6}">Sem registros.</td></tr>`}</tbody>
                </table>
                <div class="totals">
                    <span>Total Trabalhado: ${this.formatMinutes(totalWorked)}</span>
                    <span>Total Horas Extras: +${this.formatMinutes(totalOt)}</span>
                    ${totalDeficit > 0 ? `<span style="color:#DC2626;">Total Débitos: -${this.formatMinutes(totalDeficit)}</span>` : ''}
                    ${totalFolgas > 0 ? `<span>Total de Folgas: ${totalFolgas}${totalFolgasDetail}</span>` : ''}
                    ${showValues ? `<span>Total a Pagar (H. Extra): R$ ${totalVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>` : ''}
                </div>
                <script>window.onload = () => { window.print(); };</script>
            </body>
            </html>
        `);
        win.document.close();
    }
};
