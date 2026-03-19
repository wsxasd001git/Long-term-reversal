<?php
/**
 * Plugin Name: Long-term Reversal Screener
 * Plugin URI: https://github.com/ltr-screener
 * Description: Скринер стратегии Long-term Reversal для российского рынка акций
 * Version: 1.0.0
 * Author: LTR Screener Team
 * License: GPL v2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: ltr-screener
 * Domain Path: /languages
 */

if (!defined('ABSPATH')) {
    exit;
}

define('LTR_SCREENER_VERSION', '1.0.0');
define('LTR_SCREENER_PLUGIN_DIR', plugin_dir_path(__FILE__));
define('LTR_SCREENER_PLUGIN_URL', plugin_dir_url(__FILE__));

class LTR_Screener {

    private static $instance = null;

    public static function get_instance() {
        if (null === self::$instance) {
            self::$instance = new self();
        }
        return self::$instance;
    }

    private function __construct() {
        $this->init_hooks();
    }

    private function init_hooks() {
        add_filter('upload_mimes', array($this, 'allow_xlsx_upload'));
        add_filter('wp_check_filetype_and_ext', array($this, 'fix_xlsx_upload'), 10, 5);

        add_action('admin_menu', array($this, 'add_admin_menu'));
        add_action('admin_init', array($this, 'register_settings'));
        add_action('admin_enqueue_scripts', array($this, 'enqueue_admin_scripts'));

        add_action('wp_enqueue_scripts', array($this, 'enqueue_frontend_scripts'));
        add_shortcode('ltr_screener', array($this, 'render_shortcode'));

        add_action('wp_ajax_ltr_get_file_url', array($this, 'ajax_get_file_url'));
        add_action('wp_ajax_nopriv_ltr_get_file_url', array($this, 'ajax_get_file_url'));
    }

    public function allow_xlsx_upload($mimes) {
        $mimes['xlsx'] = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        $mimes['xls']  = 'application/vnd.ms-excel';
        return $mimes;
    }

    public function fix_xlsx_upload($data, $file, $filename, $mimes, $real_mime = '') {
        if (!empty($data['ext']) && !empty($data['type'])) {
            return $data;
        }
        $filetype = wp_check_filetype($filename, $mimes);
        if ('xlsx' === $filetype['ext']) {
            $data['ext']  = 'xlsx';
            $data['type'] = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        } elseif ('xls' === $filetype['ext']) {
            $data['ext']  = 'xls';
            $data['type'] = 'application/vnd.ms-excel';
        }
        return $data;
    }

    public function add_admin_menu() {
        add_options_page(
            __('LTR Screener', 'ltr-screener'),
            __('LTR Screener', 'ltr-screener'),
            'manage_options',
            'ltr-screener',
            array($this, 'render_admin_page')
        );
    }

    public function register_settings() {
        register_setting('ltr_screener_options', 'ltr_screener_settings', array(
            'sanitize_callback' => array($this, 'sanitize_settings')
        ));

        add_settings_section(
            'ltr_screener_main',
            __('Настройки источника данных', 'ltr-screener'),
            array($this, 'settings_section_callback'),
            'ltr-screener'
        );

        add_settings_field('excel_file_id',    __('Excel файл с данными', 'ltr-screener'),                  array($this, 'excel_file_callback'),      'ltr-screener', 'ltr_screener_main');
        add_settings_field('default_lookback', __('Период формирования по умолчанию (мес)', 'ltr-screener'), array($this, 'default_lookback_callback'), 'ltr-screener', 'ltr_screener_main');
        add_settings_field('default_skip',     __('Skip-период по умолчанию (мес)', 'ltr-screener'),        array($this, 'default_skip_callback'),     'ltr-screener', 'ltr_screener_main');
        add_settings_field('default_holding',  __('Период удержания по умолчанию (мес)', 'ltr-screener'),   array($this, 'default_holding_callback'),  'ltr-screener', 'ltr_screener_main');
        add_settings_field('default_topn',     __('Количество акций по умолчанию', 'ltr-screener'),         array($this, 'default_topn_callback'),     'ltr-screener', 'ltr_screener_main');
    }

    public function sanitize_settings($input) {
        $sanitized = array();
        if (isset($input['excel_file_id']))    $sanitized['excel_file_id']    = absint($input['excel_file_id']);
        if (isset($input['default_lookback'])) $sanitized['default_lookback'] = min(60, max(24, absint($input['default_lookback'])));
        if (isset($input['default_skip']))     $sanitized['default_skip']     = min(18, max(6,  absint($input['default_skip'])));
        if (isset($input['default_holding']))  $sanitized['default_holding']  = min(36, max(1,  absint($input['default_holding'])));
        if (isset($input['default_topn']))     $sanitized['default_topn']     = min(30, max(5,  absint($input['default_topn'])));
        return $sanitized;
    }

    public function settings_section_callback() {
        echo '<p>' . esc_html__('Загрузите Excel файл с ценами акций через медиа-библиотеку WordPress.', 'ltr-screener') . '</p>';
    }

    public function excel_file_callback() {
        $options   = get_option('ltr_screener_settings');
        $file_id   = isset($options['excel_file_id']) ? $options['excel_file_id'] : '';
        $file_name = $file_id ? basename(get_attached_file($file_id)) : '';
        ?>
        <div class="ltr-file-upload">
            <input type="hidden" name="ltr_screener_settings[excel_file_id]" id="ltr_excel_file_id" value="<?php echo esc_attr($file_id); ?>" />
            <input type="text" id="ltr_excel_file_name" value="<?php echo esc_attr($file_name); ?>" class="regular-text" readonly />
            <button type="button" class="button ltr-upload-btn" data-target="ltr_excel_file_id" data-name="ltr_excel_file_name">
                <?php esc_html_e('Выбрать файл', 'ltr-screener'); ?>
            </button>
            <button type="button" class="button ltr-remove-btn" data-target="ltr_excel_file_id" data-name="ltr_excel_file_name" <?php echo empty($file_id) ? 'style="display:none;"' : ''; ?>>
                <?php esc_html_e('Удалить', 'ltr-screener'); ?>
            </button>
        </div>
        <p class="description"><?php esc_html_e('Лист "цены" обязателен. Опционально: лист "дивиденды" или "Дивид".', 'ltr-screener'); ?></p>
        <?php
    }

    public function default_lookback_callback() {
        $options = get_option('ltr_screener_settings');
        $value   = isset($options['default_lookback']) ? $options['default_lookback'] : 36;
        echo '<input type="number" name="ltr_screener_settings[default_lookback]" value="' . esc_attr($value) . '" min="24" max="60" class="small-text" /> ';
        echo '<span class="description">' . esc_html__('мес (24–60)', 'ltr-screener') . '</span>';
    }

    public function default_skip_callback() {
        $options = get_option('ltr_screener_settings');
        $value   = isset($options['default_skip']) ? $options['default_skip'] : 12;
        echo '<input type="number" name="ltr_screener_settings[default_skip]" value="' . esc_attr($value) . '" min="6" max="18" class="small-text" /> ';
        echo '<span class="description">' . esc_html__('мес (6–18). Рекомендовано: 12 — исключает краткосрочный momentum', 'ltr-screener') . '</span>';
    }

    public function default_holding_callback() {
        $options = get_option('ltr_screener_settings');
        $value   = isset($options['default_holding']) ? $options['default_holding'] : 12;
        echo '<input type="number" name="ltr_screener_settings[default_holding]" value="' . esc_attr($value) . '" min="1" max="36" class="small-text" />';
    }

    public function default_topn_callback() {
        $options = get_option('ltr_screener_settings');
        $value   = isset($options['default_topn']) ? $options['default_topn'] : 10;
        echo '<input type="number" name="ltr_screener_settings[default_topn]" value="' . esc_attr($value) . '" min="5" max="30" class="small-text" />';
    }

    public function render_admin_page() {
        if (!current_user_can('manage_options')) {
            return;
        }
        ?>
        <div class="wrap">
            <h1><?php echo esc_html(get_admin_page_title()); ?></h1>

            <form action="options.php" method="post">
                <?php
                settings_fields('ltr_screener_options');
                do_settings_sections('ltr-screener');
                submit_button(__('Сохранить настройки', 'ltr-screener'));
                ?>
            </form>

            <hr>

            <h2><?php esc_html_e('Использование', 'ltr-screener'); ?></h2>
            <p><?php esc_html_e('Используйте шорткод на любой странице:', 'ltr-screener'); ?></p>
            <code>[ltr_screener]</code>

            <h3><?php esc_html_e('Параметры шорткода:', 'ltr-screener'); ?></h3>
            <ul>
                <li><code>lookback="36"</code> — <?php esc_html_e('Период формирования портфеля (24–60 мес)', 'ltr-screener'); ?></li>
                <li><code>skip="12"</code> — <?php esc_html_e('Skip-период: исключаем последние N мес из расчёта (6–18 мес)', 'ltr-screener'); ?></li>
                <li><code>holding="12"</code> — <?php esc_html_e('Период удержания (1–36 мес)', 'ltr-screener'); ?></li>
                <li><code>topn="10"</code> — <?php esc_html_e('Количество акций в портфеле (5–30)', 'ltr-screener'); ?></li>
            </ul>

            <hr>

            <h2><?php esc_html_e('Требования к Excel файлу', 'ltr-screener'); ?></h2>
            <ul>
                <li><?php esc_html_e('Формат: .xlsx', 'ltr-screener'); ?></li>
                <li><?php esc_html_e('Лист с названием "цены"', 'ltr-screener'); ?></li>
                <li><?php esc_html_e('Первый столбец: Time (даты в любом формате)', 'ltr-screener'); ?></li>
                <li><?php esc_html_e('Остальные столбцы: тикеры акций с месячными ценами', 'ltr-screener'); ?></li>
                <li><?php esc_html_e('Опционально: лист "дивиденды" или "Дивид" с дивидендами', 'ltr-screener'); ?></li>
            </ul>

            <hr>

            <h2><?php esc_html_e('О стратегии Long-term Reversal', 'ltr-screener'); ?></h2>
            <p><?php esc_html_e('Стратегия основана на исследовании De Bondt & Thaler (1985): прошлые долгосрочные проигравшие обгоняют прошлых победителей на горизонте 3–5 лет. Плагин отбирает акции с наихудшей доходностью за период формирования (за вычетом skip-периода) и формирует контрарный портфель.', 'ltr-screener'); ?></p>
        </div>
        <?php
    }

    public function enqueue_admin_scripts($hook) {
        if ('settings_page_ltr-screener' !== $hook) {
            return;
        }
        wp_enqueue_media();
        wp_enqueue_style('ltr-screener-admin', LTR_SCREENER_PLUGIN_URL . 'assets/css/admin-ltr.css', array(), LTR_SCREENER_VERSION);
        wp_enqueue_script('ltr-screener-admin', LTR_SCREENER_PLUGIN_URL . 'assets/js/admin-ltr.js', array('jquery'), LTR_SCREENER_VERSION, true);
    }

    public function enqueue_frontend_scripts() {
        global $post;
        if (!is_a($post, 'WP_Post') || !has_shortcode($post->post_content, 'ltr_screener')) {
            return;
        }

        wp_enqueue_script('chartjs',  'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js',   array(), '4.4.1',  true);
        wp_enqueue_script('sheetjs',  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',       array(), '0.18.5', true);
        wp_enqueue_style( 'ltr-screener', LTR_SCREENER_PLUGIN_URL . 'assets/css/ltr-screener.css', array(), LTR_SCREENER_VERSION);
        wp_enqueue_script('ltr-screener', LTR_SCREENER_PLUGIN_URL . 'assets/js/ltr-screener.js',   array('jquery', 'chartjs', 'sheetjs'), LTR_SCREENER_VERSION, true);

        $options   = get_option('ltr_screener_settings');
        $excel_url = '';
        if (!empty($options['excel_file_id'])) {
            $excel_url = wp_get_attachment_url($options['excel_file_id']);
        }

        wp_localize_script('ltr-screener', 'ltrScreener', array(
            'excelUrl' => $excel_url,
            'defaults' => array(
                'lookback' => isset($options['default_lookback']) ? intval($options['default_lookback']) : 36,
                'skip'     => isset($options['default_skip'])     ? intval($options['default_skip'])     : 12,
                'holding'  => isset($options['default_holding'])  ? intval($options['default_holding'])  : 12,
                'topn'     => isset($options['default_topn'])     ? intval($options['default_topn'])     : 10,
            ),
            'strings' => array(
                'loading' => __('Загрузка данных...', 'ltr-screener'),
                'error'   => __('Ошибка загрузки данных', 'ltr-screener'),
                'noData'  => __('Данные не найдены', 'ltr-screener'),
                'noFile'  => __('Excel файл не настроен. Перейдите в Настройки > LTR Screener', 'ltr-screener'),
            )
        ));
    }

    public function render_shortcode($atts) {
        $options = get_option('ltr_screener_settings');
        $atts = shortcode_atts(array(
            'lookback' => isset($options['default_lookback']) ? $options['default_lookback'] : 36,
            'skip'     => isset($options['default_skip'])     ? $options['default_skip']     : 12,
            'holding'  => isset($options['default_holding'])  ? $options['default_holding']  : 12,
            'topn'     => isset($options['default_topn'])     ? $options['default_topn']     : 10,
        ), $atts);

        ob_start();
        include LTR_SCREENER_PLUGIN_DIR . 'includes/ltr-shortcode-template.php';
        return ob_get_clean();
    }

    public function ajax_get_file_url() {
        $options   = get_option('ltr_screener_settings');
        $excel_url = '';
        if (!empty($options['excel_file_id'])) {
            $excel_url = wp_get_attachment_url($options['excel_file_id']);
        }
        wp_send_json_success(array('excelUrl' => $excel_url));
    }
}

function ltr_screener_init() {
    return LTR_Screener::get_instance();
}
add_action('plugins_loaded', 'ltr_screener_init');

register_activation_hook(__FILE__, 'ltr_screener_activate');
function ltr_screener_activate() {
    add_option('ltr_screener_settings', array(
        'excel_file_id'    => '',
        'default_lookback' => 36,
        'default_skip'     => 12,
        'default_holding'  => 12,
        'default_topn'     => 10,
    ));
}

register_deactivation_hook(__FILE__, 'ltr_screener_deactivate');
function ltr_screener_deactivate() {
    // Nothing to clean up
}
