<?php
/**
 * Shortcode template for LTR Screener
 */

if (!defined('ABSPATH')) {
    exit;
}
?>

<div id="ltr-screener-app" class="ltr-screener-container"
     data-lookback="<?php echo esc_attr($atts['lookback']); ?>"
     data-skip="<?php echo esc_attr($atts['skip']); ?>"
     data-holding="<?php echo esc_attr($atts['holding']); ?>"
     data-topn="<?php echo esc_attr($atts['topn']); ?>">

    <!-- Header -->
    <div class="ltr-header">
        <h2 class="ltr-title"><?php esc_html_e('Оптимизатор Long-term Reversal Стратегии', 'ltr-screener'); ?></h2>
        <p class="ltr-subtitle"><?php esc_html_e('Российский рынок акций · Контрарная стратегия', 'ltr-screener'); ?></p>
        <div class="ltr-stats" id="ltr-stats"></div>
    </div>

    <!-- Survivorship Bias Warning — always visible -->
    <div class="ltr-survivorship-warning">
        <div class="ltr-warning-icon">&#9888;</div>
        <div class="ltr-warning-text">
            <strong><?php esc_html_e('Предупреждение: Survivorship Bias', 'ltr-screener'); ?></strong>
            <?php esc_html_e('Если файл данных не содержит делистингованные акции, бэктест завышает реальную доходность стратегии. Долгосрочные «аутсайдеры» чаще всего подвержены делистингу — это главный риск смещения выживших для LTR.', 'ltr-screener'); ?>
        </div>
    </div>

    <!-- Loading indicator -->
    <div class="ltr-loading" id="ltr-loading">
        <div class="ltr-spinner"></div>
        <p><?php esc_html_e('Загрузка данных...', 'ltr-screener'); ?></p>
    </div>

    <!-- Error message -->
    <div class="ltr-error" id="ltr-error" style="display: none;">
        <p></p>
    </div>

    <!-- Main content -->
    <div class="ltr-content" id="ltr-content" style="display: none;">

        <!-- Controls -->
        <div class="ltr-controls">
            <div class="ltr-control-group">
                <label for="ltr-lookback"><?php esc_html_e('Период формирования (мес)', 'ltr-screener'); ?></label>
                <input type="range" id="ltr-lookback" min="12" max="60" step="3" value="<?php echo esc_attr($atts['lookback']); ?>">
                <span class="ltr-control-value" id="ltr-lookback-value"><?php echo esc_html($atts['lookback']); ?> мес</span>
                <p class="ltr-control-desc"><?php esc_html_e('Период ранжирования. 12–24 мес смешивает LTR с momentum, 36–60 мес — классический LTR', 'ltr-screener'); ?></p>
            </div>

            <div class="ltr-control-group">
                <label for="ltr-skip"><?php esc_html_e('Skip-период (мес)', 'ltr-screener'); ?></label>
                <input type="range" id="ltr-skip" min="6" max="18" step="1" value="<?php echo esc_attr($atts['skip']); ?>">
                <span class="ltr-control-value" id="ltr-skip-value"><?php echo esc_html($atts['skip']); ?> мес</span>
                <p class="ltr-control-desc"><?php esc_html_e('Исключаем последние N мес из расчёта — отделяем LTR от краткосрочного momentum', 'ltr-screener'); ?></p>
            </div>

            <div class="ltr-control-group">
                <label for="ltr-holding"><?php esc_html_e('Период удержания (мес)', 'ltr-screener'); ?></label>
                <input type="range" id="ltr-holding" min="1" max="36" step="1" value="<?php echo esc_attr($atts['holding']); ?>">
                <span class="ltr-control-value" id="ltr-holding-value"><?php echo esc_html($atts['holding']); ?> мес</span>
                <p class="ltr-control-desc"><?php esc_html_e('Как долго держим позиции перед ребалансировкой', 'ltr-screener'); ?></p>
            </div>

            <div class="ltr-control-group">
                <label for="ltr-topn"><?php esc_html_e('Количество акций в портфеле', 'ltr-screener'); ?></label>
                <input type="range" id="ltr-topn" min="5" max="30" step="1" value="<?php echo esc_attr($atts['topn']); ?>">
                <span class="ltr-control-value" id="ltr-topn-value"><?php echo esc_html($atts['topn']); ?> акций</span>
                <p class="ltr-control-desc"><?php esc_html_e('Топ N акций с наибольшим падением за период формирования', 'ltr-screener'); ?></p>
            </div>
        </div>

        <!-- Options -->
        <div class="ltr-options">

            <!-- Row 1: Dividends + Return Weighting -->
            <div class="ltr-option-row">
                <div class="ltr-option">
                    <div class="ltr-option-header">
                        <div>
                            <h4><?php esc_html_e('Учёт дивидендов', 'ltr-screener'); ?></h4>
                            <p id="ltr-dividends-desc"><?php esc_html_e('Полная доходность: рост цены + дивиденды', 'ltr-screener'); ?></p>
                        </div>
                        <button class="ltr-toggle active" id="ltr-dividends-toggle" data-enabled="true">
                            <?php esc_html_e('Включено', 'ltr-screener'); ?>
                        </button>
                    </div>
                </div>

                <div class="ltr-option">
                    <div class="ltr-option-header">
                        <div>
                            <h4><?php esc_html_e('Взвешивание по доходности', 'ltr-screener'); ?></h4>
                            <p id="ltr-weighting-desc"><?php esc_html_e('Равный вес: каждой акции 1/N капитала', 'ltr-screener'); ?></p>
                        </div>
                        <button class="ltr-toggle" id="ltr-weighting-toggle" data-enabled="false">
                            <?php esc_html_e('Выключено', 'ltr-screener'); ?>
                        </button>
                    </div>
                </div>
            </div>

            <!-- Row 2: Market Trend Filter + Volatility Filter -->
            <div class="ltr-option-row">
                <div class="ltr-option ltr-option-advanced">
                    <div class="ltr-option-header">
                        <div>
                            <h4><?php esc_html_e('Фильтр тренда рынка', 'ltr-screener'); ?></h4>
                            <p><?php esc_html_e('Портфель формируется только когда рынок выше своей скользящей средней — защита от «падающих ножей»', 'ltr-screener'); ?></p>
                        </div>
                        <button class="ltr-toggle" id="ltr-trend-toggle" data-enabled="false">
                            <?php esc_html_e('Выключено', 'ltr-screener'); ?>
                        </button>
                    </div>
                    <div class="ltr-option-body" id="ltr-trend-body" style="display: none;">
                        <label><?php esc_html_e('Период скользящей средней:', 'ltr-screener'); ?> <span id="ltr-trend-period-value">6</span> мес</label>
                        <input type="range" id="ltr-trend-period" min="3" max="12" step="1" value="6">
                        <p><?php esc_html_e('Рынок «вверх» = равновзвешенный индекс сейчас выше, чем N мес назад. Иначе — пропускаем ребалансировку', 'ltr-screener'); ?></p>
                    </div>
                </div>

                <div class="ltr-option ltr-option-advanced">
                    <div class="ltr-option-header">
                        <h4><?php esc_html_e('Фильтр волатильности', 'ltr-screener'); ?></h4>
                        <button class="ltr-toggle" id="ltr-volfilter-toggle" data-enabled="false">
                            <?php esc_html_e('Выключено', 'ltr-screener'); ?>
                        </button>
                    </div>
                    <div class="ltr-option-body" id="ltr-volfilter-body" style="display: none;">
                        <label><?php esc_html_e('Макс. волатильность:', 'ltr-screener'); ?> <span id="ltr-maxvol-value">60</span>%</label>
                        <input type="range" id="ltr-maxvol" min="20" max="100" step="5" value="60">
                        <p><?php esc_html_e('Исключает высоковолатильные аутсайдеры — снижает риск дистрессовых позиций', 'ltr-screener'); ?></p>
                    </div>
                </div>
            </div>
        </div>

        <!-- Metrics -->
        <div class="ltr-metrics" id="ltr-metrics">
            <div class="ltr-metric ltr-metric-primary">
                <span class="ltr-metric-label"><?php esc_html_e('Общая доходность', 'ltr-screener'); ?></span>
                <span class="ltr-metric-value" id="ltr-total-return">-</span>
            </div>
            <div class="ltr-metric ltr-metric-primary">
                <span class="ltr-metric-label"><?php esc_html_e('Годовая доходность', 'ltr-screener'); ?></span>
                <span class="ltr-metric-value" id="ltr-annual-return">-</span>
            </div>
            <div class="ltr-metric ltr-metric-primary">
                <span class="ltr-metric-label"><?php esc_html_e('Коэф. Шарпа', 'ltr-screener'); ?></span>
                <span class="ltr-metric-value" id="ltr-sharpe">-</span>
            </div>
            <div class="ltr-metric ltr-metric-primary">
                <span class="ltr-metric-label"><?php esc_html_e('Коэф. Сортино', 'ltr-screener'); ?></span>
                <span class="ltr-metric-value" id="ltr-sortino">-</span>
            </div>
            <div class="ltr-metric ltr-metric-primary">
                <span class="ltr-metric-label"><?php esc_html_e('Макс. просадка', 'ltr-screener'); ?></span>
                <span class="ltr-metric-value" id="ltr-drawdown">-</span>
            </div>
        </div>

        <div class="ltr-metrics-secondary">
            <div class="ltr-metric">
                <span class="ltr-metric-label"><?php esc_html_e('Средняя доходность периода', 'ltr-screener'); ?></span>
                <span class="ltr-metric-value" id="ltr-avg-return">-</span>
            </div>
            <div class="ltr-metric">
                <span class="ltr-metric-label"><?php esc_html_e('Волатильность', 'ltr-screener'); ?></span>
                <span class="ltr-metric-value" id="ltr-volatility">-</span>
            </div>
            <div class="ltr-metric">
                <span class="ltr-metric-label"><?php esc_html_e('Количество ребалансировок', 'ltr-screener'); ?></span>
                <span class="ltr-metric-value" id="ltr-trades">-</span>
            </div>
            <div class="ltr-metric">
                <span class="ltr-metric-label"><?php esc_html_e('Win Rate', 'ltr-screener'); ?></span>
                <span class="ltr-metric-value" id="ltr-win-rate">-</span>
            </div>
        </div>

        <!-- Charts -->
        <div class="ltr-charts" id="ltr-charts">
            <div class="ltr-chart-container">
                <h3><?php esc_html_e('Кривая капитала', 'ltr-screener'); ?></h3>
                <canvas id="ltr-equity-chart"></canvas>
            </div>
            <div class="ltr-chart-container">
                <h3><?php esc_html_e('Распределение доходности периодов', 'ltr-screener'); ?></h3>
                <canvas id="ltr-returns-chart"></canvas>
            </div>
        </div>

        <!-- Current Recommendations -->
        <div class="ltr-recommendations" id="ltr-recommendations">
            <div class="ltr-recommendations-header">
                <div>
                    <h3><?php esc_html_e('Текущие рекомендации', 'ltr-screener'); ?></h3>
                    <p id="ltr-recommendations-date"></p>
                    <p id="ltr-trend-note" class="ltr-trend-note" style="display:none;"></p>
                </div>
                <div class="ltr-recommendations-info">
                    <div>
                        <span class="ltr-label"><?php esc_html_e('Акций в портфеле', 'ltr-screener'); ?></span>
                        <span class="ltr-value" id="ltr-portfolio-size">-</span>
                    </div>
                    <div>
                        <span class="ltr-label"><?php esc_html_e('Схема весов', 'ltr-screener'); ?></span>
                        <span class="ltr-value" id="ltr-weight-scheme">-</span>
                    </div>
                </div>
            </div>
            <div class="ltr-stocks-grid" id="ltr-stocks-grid"></div>
            <div class="ltr-recommendations-tip">
                <p><?php esc_html_e('Портфель формируется из акций с наихудшей доходностью за период формирования. Контрарная ставка на возврат к среднему.', 'ltr-screener'); ?></p>
            </div>
        </div>

        <!-- Trade History -->
        <div class="ltr-history" id="ltr-history">
            <h3><?php esc_html_e('История ребалансировок', 'ltr-screener'); ?></h3>
            <p class="ltr-history-desc"><?php esc_html_e('Кликните на период, чтобы увидеть детали по каждой акции', 'ltr-screener'); ?></p>
            <table class="ltr-history-table">
                <thead>
                    <tr>
                        <th><?php esc_html_e('Дата покупки', 'ltr-screener'); ?></th>
                        <th><?php esc_html_e('Дата продажи', 'ltr-screener'); ?></th>
                        <th><?php esc_html_e('Акций', 'ltr-screener'); ?></th>
                        <th><?php esc_html_e('Доходность', 'ltr-screener'); ?></th>
                        <th><?php esc_html_e('Детали', 'ltr-screener'); ?></th>
                    </tr>
                </thead>
                <tbody id="ltr-history-body"></tbody>
            </table>
        </div>

        <!-- Tips -->
        <div class="ltr-tips" id="ltr-tips">
            <h3><?php esc_html_e('Анализ стратегии', 'ltr-screener'); ?></h3>
            <div id="ltr-tips-content"></div>
        </div>

    </div>
</div>
