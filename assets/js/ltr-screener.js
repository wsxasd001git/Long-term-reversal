/**
 * Long-term Reversal Screener for WordPress
 * Based on De Bondt & Thaler (1985): past long-term losers outperform past winners.
 *
 * Algorithm:
 *   Formation return = TotalReturn( t - skip - lookback  →  t - skip )
 *   Select BOTTOM N stocks (biggest losers) → buy at t, sell at t + holding
 *   Optional market trend filter: skip rebalance if equal-weighted index is below N-month avg
 *   Optional: weight proportional to |formation return| (bigger losers get more weight)
 */

(function($) {
    'use strict';

    // ── State ────────────────────────────────────────────────────────────────
    let priceData    = null;
    let dividendData = null;
    let charts       = {};
    let recalculateTimeout = null;
    let tickersCache = null;

    let settings = {
        lookbackPeriod:     36,
        skipPeriod:         12,
        holdingPeriod:      12,
        topN:               10,
        useDividends:       true,
        useVolFilter:       false,
        maxVol:             60,
        useMarketTrend:     false,
        marketTrendPeriod:  6,
        useReturnWeighting: false
    };

    // ── Init ─────────────────────────────────────────────────────────────────
    function init() {
        const $app = $('#ltr-screener-app');
        if (!$app.length) return;

        settings.lookbackPeriod = parseInt($app.data('lookback')) || ltrScreener.defaults.lookback;
        settings.skipPeriod     = parseInt($app.data('skip'))     || ltrScreener.defaults.skip;
        settings.holdingPeriod  = parseInt($app.data('holding'))  || ltrScreener.defaults.holding;
        settings.topN           = parseInt($app.data('topn'))     || ltrScreener.defaults.topn;

        $('#ltr-lookback').val(settings.lookbackPeriod);
        $('#ltr-skip').val(settings.skipPeriod);
        $('#ltr-holding').val(settings.holdingPeriod);
        $('#ltr-topn').val(settings.topN);

        bindEvents();
        fetchData();
    }

    // ── Events ───────────────────────────────────────────────────────────────
    function bindEvents() {
        $('#ltr-lookback').on('input', function() {
            settings.lookbackPeriod = parseInt($(this).val());
            $('#ltr-lookback-value').text(settings.lookbackPeriod + ' мес');
            debouncedRecalculate();
        });

        $('#ltr-skip').on('input', function() {
            settings.skipPeriod = parseInt($(this).val());
            $('#ltr-skip-value').text(settings.skipPeriod + ' мес');
            debouncedRecalculate();
        });

        $('#ltr-holding').on('input', function() {
            settings.holdingPeriod = parseInt($(this).val());
            $('#ltr-holding-value').text(settings.holdingPeriod + ' мес');
            debouncedRecalculate();
        });

        $('#ltr-topn').on('input', function() {
            settings.topN = parseInt($(this).val());
            $('#ltr-topn-value').text(settings.topN + ' акций');
            debouncedRecalculate();
        });

        $('#ltr-maxvol').on('input', function() {
            settings.maxVol = parseInt($(this).val());
            $('#ltr-maxvol-value').text(settings.maxVol);
            debouncedRecalculate();
        });

        $('#ltr-trend-period').on('input', function() {
            settings.marketTrendPeriod = parseInt($(this).val());
            $('#ltr-trend-period-value').text(settings.marketTrendPeriod);
            debouncedRecalculate();
        });

        $('#ltr-dividends-toggle').on('click', function() {
            settings.useDividends = !settings.useDividends;
            updateToggle($(this), settings.useDividends);
            $('#ltr-dividends-desc').text(settings.useDividends
                ? 'Полная доходность: рост цены + дивиденды'
                : 'Только рост цены (без дивидендов)');
            debouncedRecalculate();
        });

        $('#ltr-weighting-toggle').on('click', function() {
            settings.useReturnWeighting = !settings.useReturnWeighting;
            updateToggle($(this), settings.useReturnWeighting);
            $('#ltr-weighting-desc').text(settings.useReturnWeighting
                ? 'Больший вес — акциям с наибольшим падением'
                : 'Равный вес: каждой акции 1/N капитала');
            debouncedRecalculate();
        });

        $('#ltr-trend-toggle').on('click', function() {
            settings.useMarketTrend = !settings.useMarketTrend;
            updateToggle($(this), settings.useMarketTrend);
            $('#ltr-trend-body').toggle(settings.useMarketTrend);
            debouncedRecalculate();
        });

        $('#ltr-volfilter-toggle').on('click', function() {
            settings.useVolFilter = !settings.useVolFilter;
            updateToggle($(this), settings.useVolFilter);
            $('#ltr-volfilter-body').toggle(settings.useVolFilter);
            debouncedRecalculate();
        });
    }

    function updateToggle($btn, enabled) {
        if (enabled) {
            $btn.addClass('active').text('Включено');
        } else {
            $btn.removeClass('active').text('Выключено');
        }
        $btn.data('enabled', enabled);
    }

    // ── Data loading ─────────────────────────────────────────────────────────
    function fetchData() {
        $('#ltr-loading').show();
        $('#ltr-error').hide();
        $('#ltr-content').hide();

        if (!ltrScreener.excelUrl) {
            $('#ltr-loading').hide();
            showError(ltrScreener.strings.noFile);
            return;
        }

        fetch(ltrScreener.excelUrl)
            .then(response => {
                if (!response.ok) throw new Error('Ошибка загрузки файла');
                return response.arrayBuffer();
            })
            .then(data => {
                try {
                    const workbook = XLSX.read(data, { type: 'array', cellDates: true });

                    if (!workbook.SheetNames.includes('цены')) {
                        throw new Error('Лист "цены" не найден. Доступные листы: ' + workbook.SheetNames.join(', '));
                    }

                    const sheet = workbook.Sheets['цены'];
                    priceData = XLSX.utils.sheet_to_json(sheet, { defval: null });

                    if (!priceData || priceData.length === 0) {
                        throw new Error('Лист "цены" пуст');
                    }

                    const divSheetName = ['Дивид', 'дивиденды', 'Дивиденды', 'dividends']
                        .find(n => workbook.SheetNames.includes(n));

                    dividendData = divSheetName
                        ? XLSX.utils.sheet_to_json(workbook.Sheets[divSheetName], { defval: null })
                        : null;

                    finishLoading();
                } catch (err) {
                    $('#ltr-loading').hide();
                    showError(err.message);
                }
            })
            .catch(err => {
                $('#ltr-loading').hide();
                showError(err.message || 'Ошибка загрузки данных');
            });
    }

    function finishLoading() {
        $('#ltr-loading').hide();
        updateStats();
        recalculate();
        $('#ltr-content').show();
    }

    function debouncedRecalculate() {
        if (recalculateTimeout) clearTimeout(recalculateTimeout);
        $('#ltr-metrics').css('opacity', '0.5');
        recalculateTimeout = setTimeout(function() {
            recalculate();
            $('#ltr-metrics').css('opacity', '1');
        }, 300);
    }

    function showError(message) {
        $('#ltr-error').show().find('p').text(message);
    }

    function updateStats() {
        if (!priceData || priceData.length === 0) return;
        if (!tickersCache) {
            tickersCache = Object.keys(priceData[0]).filter(k => k !== 'Time');
        }
        const lastRow     = priceData[priceData.length - 1];
        const activeCount = tickersCache.filter(k => lastRow[k] != null && lastRow[k] > 0).length;
        $('#ltr-stats').html(
            priceData.length + ' месяцев &bull; ' +
            tickersCache.length + ' тикеров (сейчас торгуется ' + activeCount + ')'
        );
    }

    // ── Core helpers ─────────────────────────────────────────────────────────

    /**
     * Monthly volatility (annualised, %) over a slice of prices.
     */
    function calcVol(prices) {
        if (prices.length < 2) return 0;
        const returns = [];
        for (let i = 1; i < prices.length; i++) {
            if (prices[i] > 0 && prices[i - 1] > 0) {
                returns.push((prices[i] - prices[i - 1]) / prices[i - 1]);
            }
        }
        if (returns.length === 0) return 0;
        const avg = returns.reduce((a, b) => a + b, 0) / returns.length;
        const variance = returns.reduce((s, r) => s + (r - avg) ** 2, 0) / returns.length;
        return Math.sqrt(variance) * Math.sqrt(12) * 100; // annualised
    }

    function getActiveTickers(idx) {
        const all = tickersCache || Object.keys(priceData[0]).filter(k => k !== 'Time');
        return all.filter(t => priceData[idx][t] && priceData[idx][t] > 0);
    }

    // ── Market trend filter ───────────────────────────────────────────────────
    /**
     * Returns true when the equal-weighted market index at row i is higher
     * than it was marketTrendPeriod months ago (i.e., market is in uptrend).
     * When there is not enough history, defaults to true (trade allowed).
     */
    function isMarketUptrend(i) {
        const pastIdx = i - settings.marketTrendPeriod;
        if (pastIdx < 0) return true;

        const tickers = getActiveTickers(i);
        let sumCurrent = 0, sumPast = 0, count = 0;

        tickers.forEach(ticker => {
            const curr = priceData[i][ticker];
            const past = priceData[pastIdx][ticker];
            if (curr && past && curr > 0 && past > 0) {
                sumCurrent += curr;
                sumPast    += past;
                count++;
            }
        });

        if (count === 0) return true;
        return (sumCurrent / count) > (sumPast / count);
    }

    // ── LTR score calculation ─────────────────────────────────────────────────
    /**
     * Calculate LTR scores at row index i.
     * Formation window: [i - skipPeriod - lookbackPeriod] → [i - skipPeriod]
     * Returns bottom-N losers sorted ascending by total return.
     */
    function calcLTRAtIndex(i) {
        const endIdx   = i - settings.skipPeriod;
        const startIdx = endIdx - settings.lookbackPeriod;

        if (startIdx < 0 || endIdx < 0 || endIdx >= priceData.length) return null;

        const activeTickers = getActiveTickers(i);
        const scores = [];

        activeTickers.forEach(ticker => {
            const startPrice = priceData[startIdx][ticker];
            const endPrice   = priceData[endIdx][ticker];

            if (!startPrice || !endPrice || startPrice <= 0 || endPrice <= 0) return;

            // Collect prices for volatility over formation window
            const prices = [];
            for (let j = startIdx; j <= endIdx; j++) {
                if (priceData[j][ticker] && priceData[j][ticker] > 0) {
                    prices.push(priceData[j][ticker]);
                }
            }
            const vol = calcVol(prices);

            if (settings.useVolFilter && vol > settings.maxVol) return;

            // Price return over formation window
            let totalReturn = (endPrice - startPrice) / startPrice;

            // Add dividends paid during formation window
            if (settings.useDividends && dividendData) {
                let divReturn = 0;
                for (let j = startIdx + 1; j <= endIdx; j++) {
                    if (j < dividendData.length && dividendData[j] &&
                        dividendData[j][ticker] && startPrice > 0) {
                        divReturn += dividendData[j][ticker] / startPrice;
                    }
                }
                totalReturn += divReturn;
            }

            scores.push({
                ticker,
                ltrReturn:  totalReturn,   // formation-period total return (negative = loser)
                price:      priceData[i][ticker],
                volatility: vol,
                rawReturn:  totalReturn
            });
        });

        // Sort ASCENDING — worst performers (biggest losers) first
        scores.sort((a, b) => a.ltrReturn - b.ltrReturn);

        const selected = scores.slice(0, settings.topN);
        if (selected.length === 0) return null;

        // Assign weights
        if (settings.useReturnWeighting) {
            // Weight proportional to magnitude of loss: bigger loser → higher weight
            const totalMag = selected.reduce((s, x) => s + Math.abs(x.rawReturn), 0);
            if (totalMag > 0) {
                selected.forEach(s => { s.weight = Math.abs(s.rawReturn) / totalMag; });
            } else {
                selected.forEach(s => { s.weight = 1 / selected.length; });
            }
        } else {
            selected.forEach(s => { s.weight = 1 / selected.length; });
        }

        return {
            selectedStocks: selected,
            date: new Date(priceData[i].Time)
        };
    }

    // ── Backtest ─────────────────────────────────────────────────────────────
    function recalculate() {
        if (!priceData || priceData.length === 0) return;

        const minStartIdx = settings.skipPeriod + settings.lookbackPeriod;

        if (minStartIdx >= priceData.length - settings.holdingPeriod) {
            showError('Недостаточно данных для расчёта. Уменьшите период формирования или skip-период.');
            return;
        }

        let cash = 100000;
        const portfolioValues = [];
        const detailedTrades  = [];
        let skippedByTrend    = 0;

        for (let i = minStartIdx; i < priceData.length - settings.holdingPeriod; i += settings.holdingPeriod) {
            const entryDate = new Date(priceData[i].Time);

            // Market trend filter: skip rebalancing when market is in downtrend
            if (settings.useMarketTrend && !isMarketUptrend(i)) {
                skippedByTrend++;
                continue;
            }

            const result = calcLTRAtIndex(i);
            if (!result || result.selectedStocks.length === 0) continue;

            let periodReturn = 0;
            const stockDetails = [];

            result.selectedStocks.forEach(stock => {
                const buyPrice  = stock.price;
                const holdIdx   = i + settings.holdingPeriod;
                if (holdIdx >= priceData.length) return;
                const sellPrice = priceData[holdIdx][stock.ticker];

                if (!sellPrice || sellPrice <= 0) return;

                let stockReturn = (sellPrice - buyPrice) / buyPrice;

                // Add dividends during holding period
                if (settings.useDividends && dividendData) {
                    let divReturn = 0;
                    for (let j = i + 1; j <= i + settings.holdingPeriod && j < priceData.length; j++) {
                        if (j < dividendData.length && dividendData[j] &&
                            dividendData[j][stock.ticker] && buyPrice > 0) {
                            divReturn += dividendData[j][stock.ticker] / buyPrice;
                        }
                    }
                    stockReturn += divReturn;
                }

                periodReturn += stockReturn * stock.weight;

                stockDetails.push({
                    ticker:          stock.ticker,
                    formationReturn: (stock.rawReturn * 100).toFixed(2),
                    buyPrice:        buyPrice.toFixed(2),
                    sellPrice:       sellPrice.toFixed(2),
                    return:          (stockReturn * 100).toFixed(2),
                    weight:          (stock.weight * 100).toFixed(1),
                    volatility:      stock.volatility.toFixed(2)
                });
            });

            if (stockDetails.length === 0) continue;

            cash *= (1 + periodReturn);

            portfolioValues.push({
                date:   formatDate(entryDate),
                value:  cash,
                return: periodReturn * 100
            });

            detailedTrades.push({
                date:        formatDate(entryDate),
                sellDate:    formatDate(new Date(priceData[i + settings.holdingPeriod].Time)),
                totalReturn: (periodReturn * 100).toFixed(2),
                stockCount:  stockDetails.length,
                stocks:      stockDetails,
            });
        }

        if (portfolioValues.length === 0) {
            showError('Недостаточно данных для расчёта. Проверьте параметры.');
            return;
        }

        $('#ltr-error').hide();

        // ── Metrics ──────────────────────────────────────────────────────────
        const totalReturn  = ((cash - 100000) / 100000) * 100;
        const firstDate    = new Date(portfolioValues[0].date);
        const lastDate     = new Date(portfolioValues[portfolioValues.length - 1].date);
        const totalYears   = (lastDate - firstDate) / (1000 * 60 * 60 * 24 * 365.25);
        const annualReturn = totalYears > 0 ? (Math.pow(cash / 100000, 1 / totalYears) - 1) * 100 : 0;

        const periods       = portfolioValues.length;
        const periodsPerYear = 12 / settings.holdingPeriod;
        const avgReturn      = portfolioValues.reduce((s, v) => s + v.return, 0) / periods;
        const variance       = portfolioValues.reduce((s, v) => s + (v.return - avgReturn) ** 2, 0) / periods;
        const volatility     = Math.sqrt(variance);

        const annualAvgReturn = avgReturn * periodsPerYear;
        const annualVol       = volatility * Math.sqrt(periodsPerYear);
        const sharpeRatio     = annualVol > 0 ? annualAvgReturn / annualVol : 0;

        const downsideReturns = portfolioValues.filter(v => v.return < avgReturn).map(v => v.return);
        const downVariance    = downsideReturns.reduce((s, r) => s + (r - avgReturn) ** 2, 0) / periods;
        const annualDownVol   = Math.sqrt(downVariance) * Math.sqrt(periodsPerYear);
        const sortinoRatio    = annualDownVol > 0 ? annualAvgReturn / annualDownVol : sharpeRatio;

        let peak = portfolioValues[0].value;
        let maxDrawdown = 0;
        portfolioValues.forEach(v => {
            if (v.value > peak) peak = v.value;
            const dd = ((v.value - peak) / peak) * 100;
            if (dd < maxDrawdown) maxDrawdown = dd;
        });

        // Win rate
        const winRate = portfolioValues.length > 0
            ? portfolioValues.filter(v => v.return >= 0).length / portfolioValues.length * 100
            : 0;

        // Current recommendations (last data point)
        const lastIdx = priceData.length - 1;
        let currentRecs = null;
        if (lastIdx >= minStartIdx) {
            const result = calcLTRAtIndex(lastIdx);
            if (result) {
                const marketUp = !settings.useMarketTrend || isMarketUptrend(lastIdx);
                currentRecs = {
                    date:     formatDate(result.date),
                    marketUp,
                    stocks: result.selectedStocks.map((s, idx) => ({
                        ticker:          s.ticker,
                        price:           s.price.toFixed(2),
                        formationReturn: (s.rawReturn * 100).toFixed(2),
                        volatility:      s.volatility.toFixed(2),
                        weight:          (s.weight * 100).toFixed(1),
                        rank:            idx + 1
                    })),
                    portfolioSize: result.selectedStocks.length
                };
            }
        }

        updateMetrics({
            totalReturn:  totalReturn.toFixed(2),
            annualReturn: annualReturn.toFixed(2),
            avgReturn:    avgReturn.toFixed(2),
            volatility:   volatility.toFixed(2),
            sharpeRatio:  sharpeRatio.toFixed(2),
            sortinoRatio: sortinoRatio.toFixed(2),
            maxDrawdown:  maxDrawdown.toFixed(2),
            trades:       detailedTrades.length,
            years:        totalYears.toFixed(1),
            winRate:      winRate.toFixed(1)
        });

        updateCharts(portfolioValues);
        updateRecommendations(currentRecs);
        updateHistory(detailedTrades);
        updateTips({
            sharpeRatio, sortinoRatio, maxDrawdown, annualReturn,
            winRate, skippedByTrend, totalPeriods: detailedTrades.length + skippedByTrend
        });
    }

    // ── UI updates ───────────────────────────────────────────────────────────
    function formatDate(date) {
        if (typeof date === 'string') date = new Date(date);
        return date.toISOString().split('T')[0];
    }

    function updateMetrics(m) {
        const setColored = (id, val, suffix) => {
            const $el = $(id);
            const num = parseFloat(val);
            $el.text(val + (suffix || ''));
            $el.removeClass('ltr-positive ltr-negative');
            if (num > 0) $el.addClass('ltr-positive');
            else if (num < 0) $el.addClass('ltr-negative');
        };

        setColored('#ltr-total-return',  m.totalReturn,  '%');
        setColored('#ltr-annual-return', m.annualReturn, '%');
        setColored('#ltr-sharpe',        m.sharpeRatio,  '');
        setColored('#ltr-sortino',       m.sortinoRatio, '');
        setColored('#ltr-drawdown',      m.maxDrawdown,  '%');
        setColored('#ltr-avg-return',    m.avgReturn,    '%');
        $('#ltr-volatility').text(m.volatility + '%');
        $('#ltr-trades').text(m.trades + ' за ' + m.years + ' лет');

        const $wr = $('#ltr-win-rate');
        $wr.text(m.winRate + '%');
        $wr.removeClass('ltr-positive ltr-negative');
        if (parseFloat(m.winRate) >= 50) $wr.addClass('ltr-positive');
        else $wr.addClass('ltr-negative');
    }

    function updateCharts(portfolioValues) {
        if (charts.equity)  charts.equity.destroy();
        if (charts.returns) charts.returns.destroy();

        const labels = portfolioValues.map(v => v.date);

        const equityCtx = document.getElementById('ltr-equity-chart').getContext('2d');
        charts.equity = new Chart(equityCtx, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Стоимость портфеля (руб)',
                    data: portfolioValues.map(v => v.value),
                    borderColor: '#7c3aed',
                    backgroundColor: 'rgba(124, 58, 237, 0.08)',
                    fill: true,
                    tension: 0.1,
                    pointRadius: 2,
                    pointBackgroundColor: '#7c3aed'
                }]
            },
            options: {
                responsive: true,
                plugins: { legend: { position: 'top' } },
                scales: { y: { beginAtZero: false } }
            }
        });

        const recent     = portfolioValues.slice(-60);
        const returnsCtx = document.getElementById('ltr-returns-chart').getContext('2d');
        charts.returns = new Chart(returnsCtx, {
            type: 'bar',
            data: {
                labels: recent.map(v => v.date),
                datasets: [{
                    label: 'Доходность периода (%)',
                    data: recent.map(v => v.return),
                    backgroundColor: recent.map(v =>
                        v.return >= 0 ? 'rgba(124, 58, 237, 0.6)' : 'rgba(239, 68, 68, 0.7)'
                    )
                }]
            },
            options: {
                responsive: true,
                plugins: { legend: { position: 'top' } }
            }
        });
    }

    function updateRecommendations(recs) {
        if (!recs) return;

        $('#ltr-recommendations-date').text('Акции для покупки на ' + recs.date);
        $('#ltr-portfolio-size').text(recs.portfolioSize);
        $('#ltr-weight-scheme').text(settings.useReturnWeighting ? 'Пропорционально убытку' : 'Равный вес');

        const $note = $('#ltr-trend-note');
        if (settings.useMarketTrend) {
            $note.show().text(recs.marketUp
                ? 'Рынок в аптренде — ребалансировка актуальна.'
                : 'Рынок в даунтренде — фильтр заблокировал бы открытие позиций.');
            $note.toggleClass('ltr-trend-up', recs.marketUp)
                 .toggleClass('ltr-trend-down', !recs.marketUp);
        } else {
            $note.hide();
        }

        const $grid = $('#ltr-stocks-grid').empty();
        recs.stocks.forEach(stock => {
            const retClass  = parseFloat(stock.formationReturn) >= 0 ? 'ltr-positive' : 'ltr-negative';
            const highVol   = parseFloat(stock.volatility) > 60 ? 'ltr-high-vol' : '';
            $grid.append(`
                <div class="ltr-stock-card">
                    <div class="ltr-stock-header">
                        <div>
                            <span class="ltr-stock-ticker">${stock.ticker}</span>
                            <span class="ltr-stock-rank">#${stock.rank}</span>
                        </div>
                        <div class="ltr-stock-price">${stock.price} руб</div>
                    </div>
                    <div class="ltr-stock-details">
                        <div class="ltr-stock-row">
                            <span>Доходность за период:</span>
                            <span class="${retClass}">${stock.formationReturn}%</span>
                        </div>
                        <div class="ltr-stock-row">
                            <span>Волатильность:</span>
                            <span class="${highVol}">${stock.volatility}%</span>
                        </div>
                        <div class="ltr-stock-row">
                            <span>Вес в портфеле:</span>
                            <span class="ltr-weight">${stock.weight}%</span>
                        </div>
                    </div>
                </div>
            `);
        });
    }

    function updateHistory(trades) {
        const $tbody = $('#ltr-history-body').empty();

        trades.forEach((trade, idx) => {
            const retClass = parseFloat(trade.totalReturn) >= 0 ? 'ltr-positive' : 'ltr-negative';

            $tbody.append(`
                <tr class="ltr-history-row" data-idx="${idx}">
                    <td>${trade.date}</td>
                    <td>${trade.sellDate}</td>
                    <td>${trade.stockCount}</td>
                    <td class="${retClass}">${trade.totalReturn}%</td>
                    <td><button class="ltr-details-btn">Показать</button></td>
                </tr>
                <tr class="ltr-history-details" id="ltr-details-${idx}" style="display: none;">
                    <td colspan="5">
                        <div class="ltr-details-grid">
                            ${trade.stocks.map(s => `
                                <div class="ltr-detail-card">
                                    <div class="ltr-detail-header">
                                        <span class="ltr-detail-ticker">${s.ticker}</span>
                                        <span class="${parseFloat(s.return) >= 0 ? 'ltr-positive' : 'ltr-negative'}">${s.return}%</span>
                                    </div>
                                    <div class="ltr-detail-body">
                                        <div>Формирование: <span class="${parseFloat(s.formationReturn) >= 0 ? 'ltr-positive' : 'ltr-negative'}">${s.formationReturn}%</span></div>
                                        <div>Покупка: ${s.buyPrice} руб</div>
                                        <div>Продажа: ${s.sellPrice} руб</div>
                                        <div>Вес: ${s.weight}%</div>
                                        <div>Волатильность: ${s.volatility}%</div>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </td>
                </tr>
            `);
        });

        $('.ltr-details-btn').off('click').on('click', function() {
            const idx      = $(this).closest('tr').data('idx');
            const $details = $('#ltr-details-' + idx);
            $details.toggle();
            $(this).text($details.is(':visible') ? 'Скрыть' : 'Показать');
        });
    }

    function updateTips(m) {
        const tips = [];

        // Win rate
        if (m.winRate >= 55) {
            tips.push('Win Rate ' + m.winRate.toFixed(1) + '% — более половины ребалансировок прибыльны. Стратегия демонстрирует устойчивое преимущество.');
        } else if (m.winRate < 45) {
            tips.push('Win Rate ' + m.winRate.toFixed(1) + '% — менее половины периодов прибыльны. LTR может работать через редкие крупные выигрыши; оцените среднюю доходность позитивных vs негативных периодов.');
        }

        // Market trend filter
        if (settings.useMarketTrend && m.totalPeriods > 0) {
            const skippedPct = (m.skippedByTrend / m.totalPeriods * 100).toFixed(1);
            tips.push(
                'Фильтр тренда заблокировал ' + m.skippedByTrend + ' из ' + m.totalPeriods +
                ' ребалансировок (' + skippedPct + '%) — в эти периоды капитал оставался в кэше.'
            );
            if (m.skippedByTrend === 0) {
                tips.push('Фильтр тренда не заблокировал ни одного периода. Попробуйте увеличить период скользящей средней.');
            }
        }

        // Performance tips
        if (m.sharpeRatio > 0.8) {
            tips.push('Хороший коэффициент Шарпа (' + m.sharpeRatio.toFixed(2) + '): достаточная доходность за принятый риск.');
        }
        if (m.sharpeRatio < 0.3) {
            tips.push('Низкий коэффициент Шарпа. Попробуйте увеличить период формирования (48–60 мес) или включить фильтр волатильности.');
        }
        if (m.sortinoRatio > m.sharpeRatio * 1.3) {
            tips.push('Коэффициент Сортино (' + m.sortinoRatio.toFixed(2) + ') заметно выше Шарпа — стратегия асимметрична в пользу положительных периодов.');
        }
        if (Math.abs(m.maxDrawdown) > 40) {
            tips.push('Высокая просадка (' + m.maxDrawdown.toFixed(1) + '%). Контрарные стратегии склонны к большим просадкам при затяжных трендах. Рассмотрите фильтр тренда рынка или фильтр волатильности.');
        }
        if (m.annualReturn > 0) {
            tips.push('Годовая доходность: ' + m.annualReturn.toFixed(2) + '%.');
        }

        // Setting hints
        if (settings.lookbackPeriod < 36) {
            tips.push('Период формирования менее 36 мес может смешать LTR с momentum-эффектом. Рекомендуется 36–60 мес.');
        }
        if (settings.lookbackPeriod < 24) {
            tips.push('При периоде формирования 12–24 мес стратегия фактически превращается в краткосрочный contrarian — эффект отличается от классического LTR.');
        }
        if (settings.skipPeriod < 12) {
            tips.push('Skip-период менее 12 мес не полностью устраняет краткосрочный momentum (Jegadeesh & Titman, 1993). Рекомендуется 12 мес.');
        }
        if (settings.useReturnWeighting) {
            tips.push('Взвешивание по убытку: акции с наибольшим падением получают больший вес — усиливает контрарный сигнал, но повышает концентрацию в дистрессовых позициях.');
        }
        if (settings.useVolFilter) {
            tips.push('Фильтр волатильности активен (макс. ' + settings.maxVol + '% годовых): исключаются дистрессовые позиции с аномально высоким риском.');
        }
        if (!settings.useDividends) {
            tips.push('Дивиденды отключены. Для долгосрочных аутсайдеров дивидендная доходность часто выше среднего — включение даёт более реалистичный результат.');
        }

        const $tips = $('#ltr-tips-content').empty();
        if (tips.length === 0) {
            $tips.append('<p>Пока нет замечаний по текущим параметрам.</p>');
        } else {
            tips.forEach(tip => $tips.append('<p>' + tip + '</p>'));
        }
    }

    // ── Boot ──────────────────────────────────────────────────────────────────
    $(document).ready(init);

})(jQuery);
