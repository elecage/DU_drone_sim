# Parts catalog sources

Each part lists the URLs its numbers came from. Every non-null value is marked as one of:

- **verified (URL)**: read directly from the live page on 2026-12-09.
- **from search summary**: read from a web-search extract of the listed pages. The page itself was not opened.

Live access in this session: store.tmotor.com, www.ligpower.com, holybro.com (product pages and Shopify product JSON) and cdn.shopify.com (the Holybro X500 motor spec image) were readable. shop.tmotor.com redirects to www.t-hobby.com, which is blocked; the same F60 PRO V data was read on ligpower.com. www.getfpv.com still returns a Cloudflare challenge (HTTP 403), and ligpower.com sells no batteries, so no battery could be verified.

Conventions in catalog.json:

- `null` means the value was not found. Nothing was guessed.
- `thrust_table` rows with `"derived": true` were calculated from a published efficiency figure, not measured.
- `energy_wh` for batteries is nominal voltage x capacity unless the maker states it.
- `price_krw_approx` is null throughout.
- `also_fits` marks parts usable in another class. `payload_g`, `continuous_a` (power modules), `integrated_esc` and `recommended_load_g_per_rotor` are extra keys.
- Agri `motor` entries are integrated propulsion systems (motor, ESC and prop). `mass_g` is the combo mass.

## Class `fpv5`

### frame-tbs-source-one-v5 (frame): TBS Source One V5 5"

- Sources:
  - https://oscarliang.com/source-one-v5
  - https://www.racedayquads.com/products/tbs-source-one-v5-5-freestyle-long-range-frame
  - https://www.rotorama.com/product/tbs-source-one-v5-5
- from search summary: `mass_g`, `wheelbase_mm`, `max_prop_in`, `arm_count`, `stack_mounts_mm`, `arm_thickness_mm`, `material`
- Estimated, derived or conflicting:
  - mass_g 123.5 is a single retailer figure (RaceDayQuads)
  - max_prop_in 5 taken from the product name (5-inch frame)
  - motor_mount_patterns_mm not found -> null

### frame-impulserc-apex-5 (frame): ImpulseRC Apex 5"

- Sources:
  - https://www.getfpv.com/impulserc-apex-5-base-frame-kit.html
  - https://www.unmannedtechshop.co.uk/products/impulserc-apex-5-quadcopter-frame
- from search summary: `mass_g`, `wheelbase_mm`, `max_prop_in`, `arm_count`, `arm_thickness_mm`, `material`
- Estimated, derived or conflicting:
  - max_prop_in 5 from product name
  - motor_mount_patterns_mm and stack_mounts_mm not found -> null

### frame-iflight-nazgul-evoque-f5-v2 (frame): iFlight Nazgul Evoque F5 V2 frame kit (DeadCat)

- Sources:
  - https://shop.iflight.com/Nazgul-Evoque-F5-V2-O4-Frame-Kit-Pro2283
  - https://iflight-rc.eu/en/products/nazgul-evoque-f5-v2-frame-kit
- from search summary: `mass_g`, `wheelbase_mm`, `max_prop_in`, `arm_count`, `motor_mount_patterns_mm`, `stack_mounts_mm`, `arm_thickness_mm`, `material`
- Estimated, derived or conflicting:
  - max_prop_in 5 from product name

### frame-geprc-mark5 (frame): GEPRC Mark5 (GEP-MK5) Pro 5"

- Sources:
  - https://www.racedayquads.com/products/geprc-mark5-pro-5-frame
  - https://www.getfpv.com/geprc-mark5-gep-mk5-5-freestyle-frame-black-pro-version.html
  - https://newbeedrone.com/products/geprc-gep-mk5-standard-frame
- from search summary: `mass_g`, `wheelbase_mm`, `max_prop_in`, `arm_count`, `motor_mount_patterns_mm`, `stack_mounts_mm`, `arm_thickness_mm`, `material`
- Estimated, derived or conflicting:
  - mass_g 130 listed without unit on one retailer page; assumed grams
  - max_prop_in 5 from product name

### motor-tmotor-f60-pro-v-1950kv (motor): T-Motor (T-Hobby) F60 PRO V 1950KV

- Sources:
  - https://www.ligpower.com/product/f60prov-kv1950-fpv-motor.html
- verified (https://www.ligpower.com/product/f60prov-kv1950-fpv-motor.html): `mass_g`, `stator`, `kv`, `shaft_mm`, `cell_range`, `max_current_a`, `max_power_w`, `no_load_current_a`, `max_thrust_g`, `thrust_table`
- Estimated, derived or conflicting:
  - stator '2207.5' from the product name; cell_range [6,6] from the 25.2 V rating
  - internal resistance and mount pattern not listed on the page -> null

### motor-iflight-xing2-2207-1855kv (motor): iFlight XING2 2207 1855KV

- Sources:
  - https://shop.iflight.com/xing2-2207-4s-6s-fpv-motor-unibell-pro1464
  - https://iflight-rc.eu/en/products/xing2-2207-1855kv-fpv-motor
  - https://www.rotorama.com/assets/docs/a7096414bfd47dcb0cecd5ae9a9d2967/46280-1/iflight-xing2-2207-1855kv-manual-en.pdf
  - https://www.readymaderc.com/products/details/86757-xing2-2207-fpv-motor-unibell-motor-1855kv
- from search summary: `mass_g`, `stator`, `kv`, `mount_pattern_mm`, `shaft_mm`, `cell_range`, `max_current_a`, `max_power_w`, `internal_resistance_mohm`, `thrust_table`
- Estimated, derived or conflicting:
  - thrust_table has only one row (60%) visible from the iFlight manual via search snippet; column mapping (current A / thrust g / power W) inferred from the 3.59 g/W efficiency column; prop model not visible
  - cell_range [6,6] from 'optimized for 6S' wording

### motor-emax-eco-ii-2207-1900kv (motor): EMAX ECO II 2207 1900KV

- Sources:
  - https://shop.emax-usa.com/collections/hot-products/products/eco-ii-2207-brushless-motor-1700kv-1900kv-2400kv
  - https://www.getfpv.com/emax-eco-ii-series-2207-motor-1700kv-1900kv-2400kv.html
  - https://www.readymaderc.com/products/details/EMAX-ECO-II-2207-Brushless-Motor-1900KV
- from search summary: `mass_g`, `stator`, `kv`, `mount_pattern_mm`, `cell_range`, `max_thrust_g`, `thrust_table`
- Estimated, derived or conflicting:
  - mass_g 32 is a retailer approximation ('~32g')
  - only the 100% row of the EMAX bench test was found; partial-throttle rows missing

### motor-tmotor-velox-v2207-v2-1950kv (motor): T-Motor VELOX V2207 V2 1950KV

- Sources:
  - https://www.ligpower.com/product/v2207-v2-fpv-motor.html
- verified (https://www.ligpower.com/product/v2207-v2-fpv-motor.html): `mass_g`, `dimensions_mm`, `stator`, `kv`, `shaft_mm`, `cell_range`, `max_current_a`, `max_power_w`, `internal_resistance_mohm`, `no_load_current_a`, `max_thrust_g`, `thrust_table`
- Estimated, derived or conflicting:
  - mount pattern not listed on the page -> null

### prop-gemfan-hurricane-51466 (propeller): Gemfan Hurricane 51466 (3-blade)

- Sources:
  - https://www.getfpv.com/gemfan-hurricane-51466-propeller-set-of-4.html
  - https://www.kiwiquads.co.nz/product/gemfan-hurricane-51466-propellers/
- from search summary: `mass_g`, `diameter_in`, `pitch_in`, `blades`, `hub`, `material`, `recommended_motors`
- Estimated, derived or conflicting:
  - recommended_motors is a general 5-inch class note, not a manufacturer list
  - one retailer lists 5.2 g (outlier)

### prop-tmotor-t5147 (propeller): T-Motor T5147 (5.1x4.7x3)

- Sources:
  - https://www.fpvfaster.com.au/collections/propellers/products/t-motor-t5147-propeller
  - https://www.getfpv.com/t-motor-t5147-propeller-set-of-10.html
- from search summary: `mass_g`, `diameter_in`, `pitch_in`, `blades`, `hub`, `material`, `recommended_motors`
- Estimated, derived or conflicting:
  - one listing gives 5 g; 4.4 g used

### prop-hqprop-ethix-s5 (propeller): HQProp Ethix S5 5x4x3

- Sources:
  - https://www.fpvfaster.com.au/collections/propellers/products/hqprop-ethix-s5-light-grey-props-set-of-4
  - https://www.getfpv.com/hqprop-ethix-s5-light-grey-props-set-of-4.html
- from search summary: `mass_g`, `diameter_in`, `pitch_in`, `blades`, `hub`, `material`, `recommended_motors`
- Estimated, derived or conflicting:
  - recommended_motors is a general class note

### prop-dalprop-cyclone-t5046c (propeller): DALPROP Cyclone T5046C (5x4.6x3)

- Sources:
  - https://shop.emax-usa.com/collections/hot-products/products/eco-ii-2207-brushless-motor-1700kv-1900kv-2400kv
- from search summary: `diameter_in`, `pitch_in`, `blades`, `hub`, `material`, `recommended_motors`
- Estimated, derived or conflicting:
  - diameter/pitch decoded from model code 5046; hub/material not verified

### esc-speedybee-bls-50a-4in1 (esc): SpeedyBee BLS 50A 4-in-1 (30x30)

- Sources:
  - https://www.fpvfaster.com.au/collections/esc/products/speedybee-bls-50a-4in1-esc-30-5x30-5mm
  - https://www.racedayquads.com/collections/all/products/speedybee-bls-50a-3-6s-30x30-4in1-esc
  - https://st.robu.in/?p=1619480
- from search summary: `mass_g`, `dimensions_mm`, `type`, `continuous_a`, `burst_a`, `cell_range`, `mount_pattern_mm`, `firmware`
- Estimated, derived or conflicting:
  - has_current_sensor not stated in sources -> null

### esc-tmotor-f55a-pro-ii-4in1 (esc): T-Motor F55A PRO II 4-in-1

- Sources:
  - https://www.ligpower.com/product/f55a-pro-v2-4in1-fpv-esc.html
  - https://www.getfpv.com/t-motor-f55a-pro-ii-55a-3-6s-blheli32-4-in-1-esc-w-bec.html
  - https://www.fpvfaster.com.au/products/t-motor-f55a-pro-ii-4in1-32bit-blheli32-esc
  - https://pyrodrone.com/products/t-motor-f55a-pro-ii-55a-3-6s-blheli32-4-in-1-esc
- verified (https://www.ligpower.com/product/f55a-pro-v2-4in1-fpv-esc.html): `mass_g`, `dimensions_mm`, `type`, `continuous_a`, `burst_a`, `firmware`, `bec_outputs`
- from search summary: `cell_range`, `mount_pattern_mm`
- Estimated, derived or conflicting:
  - has_current_sensor not stated in sources -> null

### esc-iflight-blitz-e55-4in1 (esc): iFlight BLITZ E55 4-in-1

- Sources:
  - https://shop.iflight.com/BLITZ-E55-4-IN-1-2-6S-ESC-Pro1694
  - https://iflight-rc.eu/en/products/blitz-e55-4in1-esc
- from search summary: `mass_g`, `type`, `continuous_a`, `burst_a`, `cell_range`, `mount_pattern_mm`, `firmware`, `has_current_sensor`

### esc-holybro-tekko32-f4-50a-4in1 (esc): Holybro Tekko32 F4 4in1 50A

- Sources:
  - https://holybro.com/products/tekko32-f4-4in1-50a-esc
- verified (https://holybro.com/products/tekko32-f4-4in1-50a-esc): `mass_g`, `dimensions_mm`, `type`, `continuous_a`, `burst_a`, `cell_range`, `mount_pattern_mm`, `firmware`, `has_current_sensor`

### fc-speedybee-f405-v4 (flight_controller): SpeedyBee F405 V4 (30x30)

- Sources:
  - https://betaflight.com/docs/wiki/boards/current/SPEEDYBEEF405V4
  - https://oscarliang.com/speedybee-f405-v4/
  - https://www.getfpv.com/discontinued/speedybee-f405-v4-flight-controller-30x30.html
  - https://www.racedayquads.com/products/speedybee-f405-v4-3-6s-30x30-flight-controller
  - https://ardupilot.org/plane/docs/common-speedybeef4-v3.html
- from search summary: `mass_g`, `dimensions_mm`, `mcu`, `mount_pattern_mm`, `firmware_support`, `input_voltage_range`, `bec_outputs`, `gyro`, `has_baro`, `has_osd`
- Estimated, derived or conflicting:
  - BEC currents (3 A each) from one retailer ('3A 5V and 9V BECs')
  - UART count not found -> null

### fc-holybro-kakute-h7-v2 (flight_controller): Holybro Kakute H7 V2

- Sources:
  - https://holybro.com/products/kakute-h7-v2
  - https://docs.px4.io/main/en/flight_controller/kakuteh7v2.html
- verified (https://holybro.com/products/kakute-h7-v2): `mass_g`, `dimensions_mm`, `mcu`, `mount_pattern_mm`, `firmware_support`, `input_voltage_range`, `bec_outputs`, `uarts`, `gyro`, `has_baro`, `has_osd`
- Estimated, derived or conflicting:
  - Holybro page now says 3S-8S and 9 V 3 A (PX4 docs said 2S-8S, 9 V 1.5 A)

### fc-matek-h743-slim-v3 (flight_controller): Matek H743-SLIM V3

- Sources:
  - https://www.mateksys.com/?p=7837
  - https://www.getfpv.com/mateksys-h743-slim-v3-flight-controller.html
- from search summary: `mass_g`, `dimensions_mm`, `mcu`, `mount_pattern_mm`, `firmware_support`, `bec_outputs`, `uarts`, `gyro`, `has_baro`, `has_osd`, `also_fits`
- Estimated, derived or conflicting:
  - input_voltage_range and BEC current not found -> null

### batt-tattu-rline-v5-1200-6s (battery): Tattu R-Line V5.0 1200mAh 6S 150C

- Sources:
  - https://www.getfpv.com/tattu-r-line-version-5-0-1200mah-6s1p-150c-lipo-battery.html
  - https://www.progressiverc.com/products/tattu-r-line-v5-6s-1200mah-150c
  - https://rotorvillage.ca/tattu-r-line-v5-0-1200mah-6s-150c-lipo-xt60/
- from search summary: `mass_g`, `dimensions_mm`, `chemistry`, `cells_s`, `capacity_mah`, `c_rating_continuous`, `c_rating_burst`, `connector`, `energy_wh`
- Estimated, derived or conflicting:
  - energy_wh derived = 22.2 V x 1.2 Ah
  - height 34 vs 32 mm across listings

### batt-cnhl-black-1100-6s-100c (battery): CNHL Black Series 1100mAh 6S 100C

- Sources:
  - https://www.racedayquads.com/products/cnhl-black-series-22-2v-6s-1100mah-100c-lipo-battery-xt60
  - https://chinahobbyline.com/shop/detail/277
- from search summary: `mass_g`, `dimensions_mm`, `chemistry`, `cells_s`, `capacity_mah`, `c_rating_continuous`, `c_rating_burst`, `connector`, `energy_wh`
- Estimated, derived or conflicting:
  - energy_wh derived = 22.2 V x 1.1 Ah
  - some listings 205 g

### batt-tattu-rline-v3-1550-4s (battery): Tattu R-Line V3.0 1550mAh 4S 120C

- Sources:
  - https://www.progressiverc.com/tattu-r-line-v3-4s-1550mah-120c.html
  - https://www.racedayquads.com/products/tattu-r-line-version-3-0-1550mah-14-8v-120c-4s1p-lipo-battery-pack-with-xt60-plug
- from search summary: `mass_g`, `dimensions_mm`, `chemistry`, `cells_s`, `capacity_mah`, `c_rating_continuous`, `connector`, `energy_wh`
- Estimated, derived or conflicting:
  - energy_wh derived = 14.8 V x 1.55 Ah
  - mass 167-181 g across listings; 177 g used
  - burst rating unclear (240C quoted alongside a 130C label) -> null

### gps-matek-m10q-5883 (gps): Matek M10Q-5883

- Sources:
  - https://openelab.io/products/matek-m10q-5883-gps-compass
  - https://www.racedayquads.com/products/matek-m10q-5883-gnss-compass
- from search summary: `mass_g`, `dimensions_mm`, `chipset`, `constellations`, `has_compass`, `interface`, `also_fits`

### fpvcam-caddx-ratel-2 (fpv_camera): Caddx Ratel 2 (1/1.8" 1200TVL)

- Sources:
  - https://www.getfpv.com/caddx-ratel-2-micro-starlight-1200tvl-low-latency-fpv-camera.html
  - https://www.readymaderc.com/products/details/86888-caddx-ratel-2-starlight-analog-camera-black-with-2-1-lens
- from search summary: `mass_g`, `dimensions_mm`, `system`, `power_v_range`, `latency_ms`, `resolution`
- Estimated, derived or conflicting:
  - one retailer lists 4.5-36 V input

### fpvcam-runcam-phoenix-2 (fpv_camera): RunCam Phoenix 2 (1000TVL)

- Sources:
  - https://oscarliang.com/runcam-phoenix-2
  - https://www.racedayquads.com/products/runcam-phoenix-2-1000tvl-16-9-4-3-ntsc-pal-cmos-micro-fpv-camera
- from search summary: `mass_g`, `system`, `power_v_range`, `power_w`, `latency_ms`, `resolution`
- Estimated, derived or conflicting:
  - power_w derived from 200 mA @5 V (=1.0 W) and 85 mA @12 V (=1.02 W)
  - latency_ms 25 is an upper bound ('<25 ms')

### vtx-dji-o3-air-unit (vtx): DJI O3 Air Unit

- Sources:
  - https://www.dji.com/o3-air-unit/info
  - https://store.dji.com/product/dji-o3-air-unit
  - https://www.getfpv.com/fpv/video-transmitters/dji-o3-air-unit.html
- from search summary: `mass_g`, `system`, `power_v_range`, `latency_ms`
- Estimated, derived or conflicting:
  - power_w not published as absolute figure -> null
  - output_mw left null (only EIRP limits published)

### vtx-dji-o4-air-unit-pro (vtx): DJI O4 Air Unit Pro

- Sources:
  - https://www.dji.com/o4-air-unit/specs
  - https://store.dji.com/product/dji-o4-air-unit-pro?vid=180741
  - https://cliftoncameras.co.uk/uploads/specifications/DJI%20O4%20Air%20Unit%20Pro%20Specifications.pdf
- from search summary: `mass_g`, `dimensions_mm`, `system`, `latency_ms`
- Estimated, derived or conflicting:
  - input voltage and power draw not captured from DJI spec page -> null

### vtx-walksnail-avatar-hd-pro-kit (vtx): Walksnail (Caddx) Avatar HD Pro Kit (dual antenna)

- Sources:
  - https://www.caddxfpv.com/products/walksnail-avatar-hd-pro-kit-dual-antenna
  - https://www.getfpv.com/walksnail-avatar-hd-pro-kit-32gb-w-gyro.html
- from search summary: `mass_g`, `system`, `power_v_range`, `latency_ms`
- Estimated, derived or conflicting:
  - mass conflicts: 15.4 g (Caddx table) vs 17.6 g (retailer, VTX+gyro kit)

### vtx-tbs-unify-pro32-hv (vtx): TBS Unify Pro32 HV (MMCX)

- Sources:
  - https://www.progressiverc.com/media/tbs-unify-pro32-manual.pdf
  - https://team-blacksheep.com/products/prod:unifypro32_hv
  - https://www.getfpv.com/fpv/video-transmitters/tbs-unify-pro32-5-8ghz-video-transmitter.html
- from search summary: `mass_g`, `dimensions_mm`, `system`, `power_v_range`, `output_mw`
- Estimated, derived or conflicting:
  - output levels listed by one retailer (others say 800 mW or 1000 mW max)
  - analog latency not applicable/published -> null

### rx-radiomaster-rp1-v2 (receiver): RadioMaster RP1 V2 ELRS 2.4 GHz Nano

- Sources:
  - https://cdn.shopify.com/s/files/1/0609/8324/7079/files/RP1_User_Manual.pdf
  - https://www.racedayquads.com/products/radiomaster-rp1-v2-2-4ghz-elrs-nano-receiver
  - https://amainhobbies.com/radiomaster-rp1-v2-expresslrs-elrs-2.4ghz-nano-receiver-rm-hp0157.rx-rp1-v2/p1587084
- from search summary: `mass_g`, `dimensions_mm`, `protocol`, `frequency`, `power_v`, `telemetry_mw`
- Estimated, derived or conflicting:
  - telemetry_mw 10 from a single retailer

### rx-betafpv-elrs-nano (receiver): BETAFPV ELRS Nano Receiver 2.4G

- Sources:
  - https://betafpv.com/products/elrs-nano-receiver
- from search summary: `mass_g`, `dimensions_mm`, `protocol`, `frequency`, `power_v`, `telemetry_mw`

### rx-tbs-crossfire-nano (receiver): TBS Crossfire Nano RX

- Sources:
  - https://team-blacksheep.com/products/prod:crossfire_nano_rx
  - https://betafpv.com/products/tbs-crossfire-nano-receiver
- from search summary: `mass_g`, `dimensions_mm`, `protocol`, `frequency`, `power_v`, `also_fits`

## Class `mid`

### frame-holybro-x500-v2 (frame): Holybro X500 V2

- Sources:
  - https://holybro.com/products/x500-v2-kits
  - https://docs.px4.io/v1.15/en/frames_multicopter/holybro_x500V2_pixhawk5x
- verified (https://holybro.com/products/x500-v2-kits): `mass_g`, `dimensions_mm`, `wheelbase_mm`, `max_prop_in`, `arm_count`, `motor_mount_patterns_mm`, `arm_thickness_mm`, `material`, `payload_g`
- Estimated, derived or conflicting:
  - max_takeoff_g not published (payload_g is published instead)

### frame-holybro-s500-v2 (frame): Holybro S500 V2

- Sources:
  - https://holybro.com/products/s500-v2-kit
  - https://docs.px4.io/v1.14/en/frames_multicopter/holybro_s500_v2_pixhawk4.html
- verified (https://holybro.com/products/s500-v2-kit): `mass_g`, `dimensions_mm`, `wheelbase_mm`, `max_prop_in`, `payload_g`
- from search summary: `arm_count`, `material`
- Estimated, derived or conflicting:
  - Holybro lists 'Weight: 782g' without saying whether it is frame-only or the ARF kit
  - arm material from PX4 build log (search summary)

### frame-holybro-x650 (frame): Holybro X650 (V2) frame

- Sources:
  - https://holybro.com/products/x650-kits
  - https://docs.holybro.com/drone-development-kit/x650-development-kit/overview
- verified (https://holybro.com/products/x650-kits): `wheelbase_mm`, `motor_mount_patterns_mm`, `arm_thickness_mm`, `material`, `max_takeoff_g`, `payload_g`
- from search summary: `dimensions_mm`, `max_prop_in`, `arm_count`
- Estimated, derived or conflicting:
  - max_prop_in 15 inferred from the included Gemfan 1555 props
  - frame-only mass not published -> null (full kit 2000 g)
  - dimensions_mm (plates 160x160x2) from search summary; Holybro page lists a 120x128 mm upper/battery plate

### frame-tarot-650-sport (frame): Tarot 650 Sport (TL65S01)

- Sources:
  - https://readymaderc.com/products/details/86704-tarot-tl65s01-650-sport-carbon-quad-frame-w-retracting-gear
  - https://rcdrone.top/fa/products/tarot-650-sport-quadcopter-frame-tl65s01-fa
- from search summary: `mass_g`, `wheelbase_mm`, `arm_count`, `material`
- Estimated, derived or conflicting:
  - wheelbase_mm 600 is what two retailers list despite the '650' name; one listing calls it 'shaft diameter'
  - max prop size, arm tube and motor mount not found -> null

### frame-tarot-ironman-650 (frame): Tarot Iron Man 650 (TL65B01)

- Sources:
  - https://hobbyking.com/en_us/tarot-fy650-iron-man-650-quad-copter-carbon-kit-tl65b01.html
  - https://www.desertcart.tw/products/13568898-tarot-650.md
- from search summary: `mass_g`, `wheelbase_mm`, `arm_count`, `material`
- Estimated, derived or conflicting:
  - max_prop_in left null because the only published value (10-11") is doubtful

### frame-dji-f450 (frame): DJI Flame Wheel F450

- Sources:
  - https://www.bhphotovideo.com/c/product/1272299-REG/dji_cp_fq_000002_f450_arf_kit_with.html
  - https://www.getfpv.com/discontinued/dji-flamewheel-f450-basic-kit.html
  - https://www.amainhobbies.com/dji-flame-wheel-f450-arf-quadcopter-drone-kit-dji-fw450/p235232
- from search summary: `mass_g`, `wheelbase_mm`, `max_prop_in`, `arm_count`, `max_takeoff_g`
- Estimated, derived or conflicting:
  - max_takeoff_g = top of DJI's recommended range, not a structural limit

### motor-tmotor-air2216-ii-kv920 (motor): T-Motor AIR2216 II KV920 (Air Gear 450 II)

- Sources:
  - https://store.tmotor.com/product/air-gear-450II-combo-set.html
- verified (https://store.tmotor.com/product/air-gear-450II-combo-set.html): `mass_g`, `stator`, `kv`, `mount_pattern_mm`, `cell_range`, `max_current_a`, `max_power_w`, `internal_resistance_mohm`, `no_load_current_a`, `max_thrust_g`, `thrust_table`
- verified (https://cdn.shopify.com/s/files/1/0604/5905/7341/files/X500MotorSpec.png?v=1678791632): `mount_pattern_mm`

### motor-holybro-2216-kv920 (motor): Holybro 2216 KV920 (X500 V2 / S500 V2 kit motor = AIR2216 II)

- Sources:
  - https://holybro.com/products/x500-v2-kits
  - https://cdn.shopify.com/s/files/1/0604/5905/7341/files/X500MotorSpec.png?v=1678791632
- verified (https://cdn.shopify.com/s/files/1/0604/5905/7341/files/X500MotorSpec.png?v=1678791632): `mass_g`, `dimensions_mm`, `stator`, `kv`, `mount_pattern_mm`, `shaft_mm`, `cell_range`, `max_current_a`, `max_power_w`, `internal_resistance_mohm`, `no_load_current_a`, `max_thrust_g`, `thrust_table`
- Estimated, derived or conflicting:
  - shaft_mm 3 read from the drawing ('O3' at the shaft end); prop thread is M6

### motor-tmotor-mn3508-kv380 (motor): T-Motor MN3508 KV380

- Sources:
  - https://store.tmotor.com/product/mn3508-motor-navigator-type.html
  - https://zbotic.in/product/t-motor-mn3508-kv380-brushless-motor-for-drone/
- verified (https://store.tmotor.com/product/mn3508-motor-navigator-type.html): `mass_g`, `dimensions_mm`, `stator`, `kv`, `shaft_mm`, `cell_range`, `max_current_a`, `max_power_w`, `internal_resistance_mohm`, `no_load_current_a`, `max_thrust_g`, `thrust_table`
- from search summary: `mount_pattern_mm`
- Estimated, derived or conflicting:
  - mount_pattern_mm '25x25 (4-M3)' from a retailer listing (T-Motor drawing is an image)

### motor-tmotor-mn4014-kv330 (motor): T-Motor MN4014 KV330

- Sources:
  - https://store.tmotor.com/product/mn4014-kv330-motor-navigator-type.html
  - https://www.flyingtech.co.uk/product/t-motor-mn4014-330kv-brushless-motor-for-holybro-x650-cw-ccw
- verified (https://store.tmotor.com/product/mn4014-kv330-motor-navigator-type.html): `mass_g`, `dimensions_mm`, `stator`, `kv`, `shaft_mm`, `cell_range`, `max_current_a`, `max_power_w`, `internal_resistance_mohm`, `no_load_current_a`, `max_thrust_g`, `thrust_table`
- Estimated, derived or conflicting:
  - mount pattern not given in text (drawing is an image) -> null; FlyingTech lists 149 g (T-Motor says 171 g incl. cable)

### prop-holybro-1045 (propeller): Holybro 1045 propeller (X500/S500)

- Sources:
  - https://www.readymaderc.com/products/details/87244-holybro-1045-propeller-set-2cw-2ccw-x500-s500-spare-parts
  - https://www.unmannedtechshop.co.uk/products/holybro-1045-propeller-set-for-s500-x500-pack-of-4
- verified (https://cdn.shopify.com/s/files/1/0604/5905/7341/files/X500MotorSpec.png?v=1678791632): `mass_g`, `dimensions_mm`, `diameter_in`, `pitch_in`, `material`
- from search summary: `blades`, `recommended_motors`
- Estimated, derived or conflicting:
  - retailer listings describe it as ABS, ~12 g; Holybro sheet (T1045II) used

### prop-tmotor-t1045 (propeller): T-Motor T1045 (Air Gear 450 II)

- Sources:
  - https://store.tmotor.com/product/air-gear-450II-combo-set.html
- verified (https://store.tmotor.com/product/air-gear-450II-combo-set.html): `mass_g`, `diameter_in`, `pitch_in`, `blades`, `material`, `recommended_motors`

### prop-tmotor-15x5-cf (propeller): T-Motor 15x5 CF (P15x5 polished)

- Sources:
  - https://store.tmotor.com/goods.php?id=381
- verified (https://store.tmotor.com/goods.php?id=381): `mass_g`, `dimensions_mm`, `diameter_in`, `pitch_in`, `blades`, `material`
- from search summary: `hub`, `recommended_motors`
- Estimated, derived or conflicting:
  - hub description and recommended_motors are generic

### esc-tmotor-air-20a (esc): T-Motor AIR 20A (Air Gear 450 II ESC)

- Sources:
  - https://store.tmotor.com/product/air-gear-450II-combo-set.html
- verified (https://store.tmotor.com/product/air-gear-450II-combo-set.html): `mass_g`, `dimensions_mm`, `type`, `continuous_a`, `burst_a`, `cell_range`, `firmware`, `has_current_sensor`
- Estimated, derived or conflicting:
  - has_current_sensor false assumed (none listed)

### esc-hobbywing-xrotor-40a (esc): Hobbywing XRotor 40A (APAC)

- Sources:
  - https://hobbywing.com/en/products/xrotor-40a122
  - https://rcdrone.top/products/hobbywing-xrotor-40a-esc
  - https://www.readymaderc.com/products/details/85497-hobbywing-xrotor-40a-2-6s-opto-esc-for-multirotor
- from search summary: `mass_g`, `dimensions_mm`, `type`, `continuous_a`, `burst_a`, `cell_range`, `firmware`, `has_current_sensor`
- Estimated, derived or conflicting:
  - specs are from resellers (official page values not captured)
  - has_current_sensor false assumed (none mentioned)

### esc-tmotor-air-40a (esc): T-Motor AIR 40A

- Sources:
  - https://uk.robotshop.com/products/t-motor-40a-air-multirotor-esc
  - https://store.tmotor.com/goods.php?id=368
- verified (https://store.tmotor.com/goods.php?id=368): `continuous_a`, `cell_range`
- from search summary: `mass_g`, `dimensions_mm`, `type`, `burst_a`, `firmware`, `has_current_sensor`
- Estimated, derived or conflicting:
  - burst_a, mass and dimensions from RobotShop (T-Motor spec table is an image); identical to the Hobbywing XRotor 40A listing - verify
  - has_current_sensor false assumed

### esc-tmotor-flame-60a-12s (esc): T-Motor FLAME 60A 12S (V2)

- Sources:
  - https://store.tmotor.com/product/flame-60a-12s-V2-esc.html
  - https://www.worldronemarket.com/product/t-motor-flame-60a-12s/
  - https://upgraderc.com/products/flame-60a-hv-12s-waterproof-esc
- verified (https://store.tmotor.com/product/flame-60a-12s-V2-esc.html): `continuous_a`, `burst_a`, `cell_range`
- from search summary: `mass_g`, `dimensions_mm`, `type`, `firmware`, `has_current_sensor`, `also_fits`
- Estimated, derived or conflicting:
  - mass/dimensions from reseller (HV version); not on T-Motor page
  - has_current_sensor false assumed

### esc-holybro-blheli-s-20a (esc): Holybro BLHeli_S 20A (X500 V2 / S500 V2 kit ESC)

- Sources:
  - https://holybro.com/products/x500-v2-kits
  - https://cdn.shopify.com/s/files/1/0604/5905/7341/files/X500MotorSpec.png?v=1678791632
- verified (https://cdn.shopify.com/s/files/1/0604/5905/7341/files/X500MotorSpec.png?v=1678791632): `mass_g`, `dimensions_mm`, `type`, `continuous_a`, `burst_a`, `cell_range`, `firmware`
- from search summary: `has_current_sensor`
- Estimated, derived or conflicting:
  - has_current_sensor false assumed (none listed)

### fc-holybro-pixhawk-6c (flight_controller): Holybro Pixhawk 6C

- Sources:
  - https://holybro.com/products/pixhawk-6c
  - https://docs.px4.io/v1.16/en/flight_controller/pixhawk6c.html
- verified (https://holybro.com/products/pixhawk-6c): `mass_g`, `dimensions_mm`, `mcu`, `firmware_support`, `input_voltage_range`, `gyro`, `has_baro`
- from search summary: `uarts`, `has_osd`
- Estimated, derived or conflicting:
  - uarts 5 = TELEM1-3 + GPS1-2 per PX4 mapping (search summary)

### fc-holybro-pixhawk-6x (flight_controller): Holybro Pixhawk 6X (Rev 8, standard baseboard)

- Sources:
  - https://holybro.com/products/pixhawk-6x
  - https://docs.px4.io/v1.16/en/flight_controller/pixhawk6x
- verified (https://holybro.com/products/pixhawk-6x): `mass_g`, `dimensions_mm`, `mcu`, `firmware_support`, `input_voltage_range`, `gyro`, `has_baro`
- from search summary: `uarts`, `has_osd`
- Estimated, derived or conflicting:
  - mass_g 103.8 derived = 31.3 g FC module + 72.5 g aluminium standard baseboard
  - uarts 5 inferred from PX4 TELEM/GPS mapping (search summary)

### fc-cubepilot-cube-orange-plus (flight_controller): CubePilot Cube Orange+ (with carrier)

- Sources:
  - https://docs.px4.io/v1.16/en/flight_controller/cubepilot_cube_orangeplus.html
  - https://ardupilot.org/copter/docs/common-thecubeorange-overview.html
- from search summary: `dimensions_mm`, `mcu`, `firmware_support`, `input_voltage_range`, `gyro`, `has_baro`, `has_osd`
- Estimated, derived or conflicting:
  - mass not found -> null

### batt-tattu-5200-4s-35c (battery): Tattu 5200mAh 4S 35C (G-Tech) XT60

- Sources:
  - https://www.readymaderc.com/products/details/tattu-5200mah-4s1p-35c-xt60
  - https://www.grepow.com/uav-battery/tattu-g-tech-4s-5200mah-14-8v-35c-lipo-drone-battery.html
  - https://pyrodrone.com/collections/in-stock-items-only/products/tattu-5200mah-14-8v-35c-4s1p-lipo-battery-pack-with-xt60-plug-1
- from search summary: `mass_g`, `dimensions_mm`, `chemistry`, `cells_s`, `capacity_mah`, `c_rating_continuous`, `c_rating_burst`, `connector`, `energy_wh`
- Estimated, derived or conflicting:
  - energy_wh derived = 14.8 V x 5.2 Ah
  - mass 422-436.5 g across listings

### batt-tattu-10000-6s-25c (battery): Tattu 10000mAh 6S 25C

- Sources:
  - https://robokits.co.in/batteries-chargers/tattu-battery/tattu-10000mah-6s-25c-22.2v-lipo-battery?cPath=&
  - https://www.gensace.de/tattu-plus-10000mah-22-2v-25c-6s1p-lipo-battery-pack-with-as150-xt150-plug.html
- from search summary: `mass_g`, `dimensions_mm`, `chemistry`, `cells_s`, `capacity_mah`, `c_rating_continuous`, `connector`, `energy_wh`
- Estimated, derived or conflicting:
  - energy_wh derived = 22.2 V x 10 Ah
  - mass 1350-1517 g depending on variant

### batt-tattu-plus-16000-6s-15c (battery): Tattu Plus 16000mAh 6S 15C (smart)

- Sources:
  - https://www.getfpv.com/tattu-plus-16000mah-22-2v-15c-6s-lipo-smart-battery-pack.html
  - https://www.gensace.de/tattu-plus-16000mah-22-2v-15c-6s1p-lipo-battery-pack-with-as150-xt150-plug.html
- from search summary: `mass_g`, `dimensions_mm`, `chemistry`, `cells_s`, `capacity_mah`, `c_rating_continuous`, `c_rating_burst`, `connector`, `energy_wh`
- Estimated, derived or conflicting:
  - energy_wh derived = 22.2 V x 16 Ah
  - user manual lists 1932 g / 203x82x70 mm

### gps-holybro-micro-m10 (gps): Holybro Micro M10 GPS (with case)

- Sources:
  - https://holybro.com/products/micro-m10-gps
  - https://docs.holybro.com/gps-and-rtk-system/m8n-m9n-m10-gps/micro-m10-m9n-gps/overview
- verified (https://holybro.com/products/micro-m10-gps): `mass_g`, `dimensions_mm`, `chipset`, `constellations`, `has_compass`, `interface`, `connector`, `also_fits`

### gps-holybro-m10-standard (gps): Holybro M10 GPS (standard, 10-pin)

- Sources:
  - https://holybro.com/products/m10-gps
- verified (https://holybro.com/products/m10-gps): `mass_g`, `dimensions_mm`, `chipset`, `has_compass`, `connector`
- from search summary: `constellations`, `interface`
- Estimated, derived or conflicting:
  - constellation list assumed same as Micro M10 (page says 'up to 4 GNSS')

### gps-holybro-h-rtk-f9p-helical (gps): Holybro H-RTK F9P Helical

- Sources:
  - https://holybro.com/products/h-rtk-f9p-helical
  - https://ardupilot.org/copter/docs/common-holybro-rtk-f9p.html
- verified (https://holybro.com/products/h-rtk-f9p-helical): `mass_g`, `dimensions_mm`, `chipset`
- from search summary: `constellations`, `has_compass`, `interface`
- Estimated, derived or conflicting:
  - constellations are the generic F9P set (page table lists GPS L1C/A, L2C, GLONASS L1OF... not fully captured)
  - has_compass/IST8310 from product title

### gps-cubepilot-here3plus (gps): CubePilot Here3+

- Sources:
  - https://www.getfpv.com/cubepilot-here3-can-gnss-gps-module-w-istand.html
  - https://uk.robotshop.com/products/cubepilot-here3-gps-module-istand
- from search summary: `mass_g`, `dimensions_mm`, `chipset`, `has_compass`, `interface`

### pm-holybro-pm02-v3 (bec_pdb): Holybro PM02 V3 12S (analog power module)

- Sources:
  - https://holybro.com/products/pm02-v3-12s-power-module
  - https://docs.px4.io/main/en/power_module/holybro_pm02.html
- verified (https://holybro.com/products/pm02-v3-12s-power-module): `mass_g`, `input_voltage_range`, `outputs`, `has_current_sensor`, `max_current_a`, `continuous_a`

### pm-holybro-pm02d (bec_pdb): Holybro PM02D (digital power module, 2-12S)

- Sources:
  - https://holybro.com/products/pm02d-power-module
- verified (https://holybro.com/products/pm02d-power-module): `mass_g`, `input_voltage_range`, `outputs`, `has_current_sensor`, `max_current_a`, `continuous_a`

### pdb-holybro-60a (bec_pdb): Holybro Power Distribution Board (PDB) 60A (X500 V2 kit PDB)

- Sources:
  - https://holybro.com/products/power-distribution-board-pdb
- verified (https://holybro.com/products/power-distribution-board-pdb): `has_current_sensor`, `max_current_a`, `continuous_a`
- Estimated, derived or conflicting:
  - mass not published (store shipping weight 40-50 g is not the board mass)

### pm-holybro-pm06-v2 (bec_pdb): Holybro PM06 V2 (micro power module / PDB)

- Sources:
  - https://holybro.com/products/micro-power-module-pm06-v2
  - https://cdn.shopify.com/s/files/1/0604/5905/7341/files/PM06V2-14S_Power_Module__Manual.pdf
- verified (https://holybro.com/products/micro-power-module-pm06-v2): `mass_g`, `dimensions_mm`, `input_voltage_range`, `outputs`, `has_current_sensor`, `max_current_a`, `also_fits`, `continuous_a`

### gimbal-siyi-a8-mini (gimbal_camera): SIYI A8 mini

- Sources:
  - https://siyi.biz/en/product/tri-axis-single-camera-gimbal/a8-mini/spec/
  - https://www.manualslib.com/manual/3251738/Siyi-A8-Mini.html?page=18
  - https://www.readymaderc.com/products/details/87067-siyi-a8-mini-4k-8mp-ultra-hd-6x-digital-zoom-gimbal-camera
- from search summary: `mass_g`, `dimensions_mm`, `axes`, `sensor`, `zoom`, `thermal`, `interface`
- Estimated, derived or conflicting:
  - power_v / power_w not captured from official spec -> null

### gimbal-siyi-zr10 (gimbal_camera): SIYI ZR10

- Sources:
  - https://siyi.biz/en/product/tri-axis-single-camera-gimbal/zr10/spec/
  - https://www.mybotshop.de/SIYI-ZR10-Gimbal-Camera_2
- from search summary: `mass_g`, `dimensions_mm`, `axes`, `sensor`, `zoom`, `thermal`, `power_w`, `interface`
- Estimated, derived or conflicting:
  - power_w 5 and mass 381 g from reseller listing
  - power_v not captured -> null

### gimbal-siyi-zt6 (gimbal_camera): SIYI ZT6 (thermal + visible)

- Sources:
  - https://siyi.biz/en/product/tri-axis-multi-sensor-gimbal-pod/zt6/spec/
  - https://siyi.biz/en/product/tri-axis-multi-sensor-gimbal-pod/zt6/
- from search summary: `mass_g`, `dimensions_mm`, `axes`, `sensor`, `thermal`, `power_v`, `power_w`
- Estimated, derived or conflicting:
  - thermal lens focal length conflicts (19 mm page vs 13 mm manual)
  - interface not captured -> null

### gimbal-siyi-zt30 (gimbal_camera): SIYI ZT30 (4-sensor pod)

- Sources:
  - https://siyi.biz/en/product/tri-axis-multi-sensor-gimbal-pod/zt30/spec/
  - https://www.mybotshop.de/SIYI-ZT30_1
- from search summary: `mass_g`, `axes`, `sensor`, `zoom`, `thermal`, `power_v`, `power_w`
- Estimated, derived or conflicting:
  - 30x/180x zoom figure from a retailer
  - sensor list paraphrased from product name ('multi-sensor pod')
  - interface not captured -> null

### rx-radiomaster-er6 (receiver): RadioMaster ER6 ELRS 2.4 GHz PWM (6ch)

- Sources:
  - https://radiomasterrc.com/products/er6-2-4ghz-elrs-pwm-receiver
  - https://hobbyking.com/en_us/radiomaster-er6-fcc-2-4ghz-6ch-elrs-pwm-receiver-w-dual-antenna.html
- from search summary: `mass_g`, `dimensions_mm`, `protocol`, `frequency`, `power_v`, `telemetry_mw`

## Class `agri`

### frame-eft-e416p (frame): EFT E416P 16L (4-axis)

- Sources:
  - https://www.hnhcart.com/products/eft-e416p-16l-4-axis-agricultural-drone-frame
  - https://bharatskytech.com/product/eft-e416p-16l-agricultural-drone-frame/
  - https://www.3dxr.co.uk/multirotor-c3/multirotor-frames-c97/eft-e416p-16l-agricultural-crop-sprayer-drone-frame-kit-p4303
- from search summary: `mass_g`, `dimensions_mm`, `wheelbase_mm`, `max_prop_in`, `arm_count`, `material`, `max_takeoff_g`, `tank_l`
- Estimated, derived or conflicting:
  - max_prop_in 34 from one listing (another recommends 30")
  - material not quoted -> generic description
  - all figures are reseller listings

### frame-eft-e616p (frame): EFT E616P 16L (6-axis)

- Sources:
  - https://druav.com/products/eft-e616p-agriculture-drone
  - https://bharatskytech.com/product/eft-e616p-16l-agricultural-drone-frame/
  - https://kspelectronics.in/product/eft-e616p-16l-hexacopter-agriculture-spraying-drone-precision-farming-with-advanced-drone-technology/
- from search summary: `mass_g`, `wheelbase_mm`, `max_prop_in`, `arm_count`, `max_takeoff_g`, `tank_l`
- Estimated, derived or conflicting:
  - wheelbase conflicts: 1362 / 1628 / 1644 mm across listings
  - mass 6.41 vs 6.5 kg

### frame-eft-e420p (frame): EFT E420P 20L (4-axis)

- Sources:
  - https://rc-wing.com/products/eft-e420-4-axis-20l-drone
  - https://bharatskytech.com/product/eft-e420p-20l-agricultural-drone-frame/
  - https://rcdrone.top/products/eft-e420p-agriculture-drone
- from search summary: `mass_g`, `dimensions_mm`, `wheelbase_mm`, `max_prop_in`, `arm_count`, `tank_l`
- Estimated, derived or conflicting:
  - max_prop_in 42 = upper end of '40-42 inch' recommendation from one source
  - frame mass 6.55 kg vs 5.14 kg (14S variant)

### frame-eft-z30 (frame): EFT Z30 30L (4-axis, complete airframe)

- Sources:
  - https://flycaststore.com/30l-agriculture-drone-eft-z30/
  - https://www.rotorxpress.com/product/eft-z30-30l-agriculture-drone-4-axis-30kg-30l-agricultural-uav-large-capacity-pesticide-spraying-aircraft-automatic-seeding-for-spraying-fruit-trees-basic-set
  - https://dronezoid.com/product/eft-z30-4-axis-30kg-30l-agricultural-drone-with-camera-and-transmitter-for-spraying-fruit-trees/
- from search summary: `mass_g`, `dimensions_mm`, `wheelbase_mm`, `max_prop_in`, `arm_count`, `max_takeoff_g`, `tank_l`
- Estimated, derived or conflicting:
  - mass_g includes the integrated power system (not a bare frame)

### motor-hobbywing-x8-100kv (motor): Hobbywing XRotor X8 integrated system (100KV, 80A ESC)

- Sources:
  - https://www.hobbywing.com/en/uploads/file/20240416/6b4aff6a588836c29c6345663608c21f.pdf
  - https://www.worldronemarket.com/product/hobbywing-xrotor-x8-system/
  - https://multirotors.store/products/xrotor-x8-system
  - https://hobbywinguav.com/product/x8-8120-100kv/
  - https://elecfy.in/product/hobbywing-xrotor-x8-motor-and-x8-3090-or-3011-folding-propeller-combo-kit-cw/
- from search summary: `mass_g`, `stator`, `kv`, `cell_range`, `max_power_w`, `max_thrust_g`, `thrust_table`, `integrated_esc`, `recommended_load_g_per_rotor`
- Estimated, derived or conflicting:
  - table rows 45/51/66% from World Drone Market, 100% from Multirotors.store (both reproduce the Hobbywing 48 V table; a Hobbywing manual labels the same data '29 inch')
  - max_power_w 2490 from a reseller
  - stator '8120' from 81x20 mm stator listing

### motor-hobbywing-x9-plus (motor): Hobbywing XRotor X9 Plus integrated system (150A FOC)

- Sources:
  - https://www.hobbywing.com/en/products/xrotor-x9-plus112
  - https://www.hobbywing.com/en/uploads/file/20260707/26771acb46fcf6f0be0892bf945c1af2.pdf
  - https://www.hobbywing.com/en/uploads/file/20231229/8706a696d9efa2ed7ed62e900422ea80.pdf
  - https://openelab.io/products/hobbywing-x9-plus-thrust-system
- from search summary: `mass_g`, `dimensions_mm`, `stator`, `kv`, `cell_range`, `max_thrust_g`, `thrust_table`, `integrated_esc`, `recommended_load_g_per_rotor`
- Estimated, derived or conflicting:
  - 42-57% rows are rounded ('about') thrust values from a search summary of the Hobbywing table
  - 69% row from a different Hobbywing page than 81/90% rows
  - no 100% row published in what was found; 90% row (27.7 kg) slightly exceeds the 27 kg rating
  - KV conflicts: 100 (X9 Plus) vs 110 (original X9)
  - stator '9620' from 96x20 mm

### motor-tmotor-a8-kv115 (motor): T-Motor A8 modular propulsion (KV115, 14S FOC 100A, MF3119P)

- Sources:
  - https://store.tmotor.com/product/a8-uav-modular-propulsion-kit.html
  - https://uav-en.tmotor.com/2024/a_series_0726/1215.html
- verified (https://store.tmotor.com/product/a8-uav-modular-propulsion-kit.html): `mass_g`, `dimensions_mm`, `stator`, `kv`, `cell_range`, `max_current_a`, `max_thrust_g`, `integrated_esc`, `recommended_load_g_per_rotor`, `thrust_table`
- Estimated, derived or conflicting:
  - stator '8120' encodes 81x20 mm
  - uav-en.tmotor.com page (search summary) lists 1290 g and 8.9 g/W at 6 kg - store page values used
  - 10 L/16 L recommendation from search summary of the series page

### motor-tmotor-a10-kv120 (motor): T-Motor A10 modular propulsion (KV120, 14S FOC 100A, MF3424P)

- Sources:
  - https://store.tmotor.com/product/a10-uav-modular-propulsion-kit.html
  - https://uav-en.tmotor.com/2024/a_series_0801/1219.html
  - https://uav-en.tmotor.com/Multirotor/PropulsionSystem/a_series/
- verified (https://store.tmotor.com/product/a10-uav-modular-propulsion-kit.html): `mass_g`, `dimensions_mm`, `stator`, `kv`, `cell_range`, `max_current_a`, `max_thrust_g`, `integrated_esc`, `recommended_load_g_per_rotor`, `thrust_table`
- Estimated, derived or conflicting:
  - stator '9915' encodes 99x15 mm
  - uav-en page (search summary) lists 1550 g, 22 kg max, 7.6 g/W at 11 kg - store page values used
  - 16 L/25 L recommendation from search summary

### motor-tmotor-a10l-kv110 (motor): T-Motor A10L modular propulsion (KV110, MF3628P)

- Sources:
  - https://uav-en.tmotor.com/2024/a_series_0801/1220.html
  - https://uav-en.tmotor.com/Multirotor/PropulsionSystem/a_series/
- from search summary: `mass_g`, `stator`, `kv`, `cell_range`, `max_thrust_g`, `thrust_table`, `integrated_esc`, `recommended_load_g_per_rotor`
- Estimated, derived or conflicting:
  - 13000 g / 1781 W point DERIVED from published 7.3 g/W at 13 kg
  - ESC rating conflicts 200A vs 100A
  - stator '9919' from 99x19 mm

### prop-tmotor-mf3119p (propeller): T-Motor MF3119P polymer folding

- Sources:
  - https://store.tmotor.com/product/mf3119p-polymer-folding-prop.html
- verified (https://store.tmotor.com/product/mf3119p-polymer-folding-prop.html): `mass_g`, `dimensions_mm`, `diameter_in`, `pitch_in`, `blades`, `hub`, `material`, `recommended_motors`
- Estimated, derived or conflicting:
  - hub description generic

### prop-hobbywing-mfp-36x19 (propeller): Hobbywing MFP 36x19.0 (36190) folding

- Sources:
  - https://www.hobbywing.com/en/uploads/file/20260104/31eb10feb0f2b54ccb7b2e23700c6485.pdf
- from search summary: `mass_g`, `diameter_in`, `pitch_in`, `blades`, `hub`, `recommended_motors`
- Estimated, derived or conflicting:
  - blade mass seems low for 36"; verify against physical part

### prop-hobbywing-3090 (propeller): Hobbywing 3090 folding (X8)

- Sources:
  - https://elecfy.in/product/hobbywing-xrotor-x8-motor-and-x8-3090-or-3011-folding-propeller-combo-kit-cw/
- from search summary: `diameter_in`, `pitch_in`, `blades`, `hub`, `recommended_motors`
- Estimated, derived or conflicting:
  - diameter/pitch decoded from model code 3090

### fc-jiyi-kpp-v2 (flight_controller): JIYI K++ V2 (agricultural)

- Sources:
  - https://www.worldronemarket.com/product/jiyi-k-v2-flight-controller/
  - https://robu.in/product/jiyi-k-v2-flight-controller-kit/
  - https://rcdrone.top/products/jiyi-k-v2-flight-control
- from search summary: `firmware_support`, `input_voltage_range`, `has_osd`
- Estimated, derived or conflicting:
  - input range from a reseller kit listing; most fields unknown

### batt-tattu-3-14s-22000-25c (battery): Tattu 3.0 14S 22000mAh 53.2V 25C (smart, HV)

- Sources:
  - https://www.grepow.com/uav-battery/tattu-3-0-14s-22000mah-53-2v-25c-lipo-smart-drone-battery-pack.html
- from search summary: `mass_g`, `dimensions_mm`, `chemistry`, `cells_s`, `capacity_mah`, `c_rating_continuous`, `connector`, `energy_wh`

### batt-tattu-pro-14s-22000-25c (battery): Tattu Pro 14S 22000mAh 51.8V 25C (smart, AS150U-F)

- Sources:
  - https://www.nextfpv.com/products/tattu-pro-22000mah-51-8v-25c-14s1p-lipo-smart-battery-pack-with-as150u-f-plug
  - https://www.worldronemarket.com/product/tattu-pro-22000mah-25c-14s1p-battery/
- from search summary: `mass_g`, `chemistry`, `cells_s`, `capacity_mah`, `c_rating_continuous`, `connector`, `energy_wh`
- Estimated, derived or conflicting:
  - mass 7350 g vs ~7200 g across retailers

### batt-tattu-3-14s-28000-25c (battery): Tattu 3.0 14S 28000mAh 25C (smart)

- Sources:
  - https://www.grepow.com/uav-battery/tattu-3-0-14s-28000mah-53-2v-25c-lipo-smart-drone-battery.html
  - https://www.gensace.de/tattu-3-0-28000mah-51-8v-25c-14s1p-hv-lipo-battery-pack-with-molex-plug.html
- from search summary: `mass_g`, `dimensions_mm`, `chemistry`, `cells_s`, `capacity_mah`, `c_rating_continuous`, `c_rating_burst`, `connector`, `energy_wh`
- Estimated, derived or conflicting:
  - energy_wh 1489.6 is for the 53.2 V HV version (51.8 V version = 1450.4 Wh, derived)
  - burst 50C from one source

### batt-tattu-plus-12s-16000-15c (battery): Tattu Plus 1.0 12S 16000mAh 15C (compact, smart)

- Sources:
  - https://www.grepow.com/battery-news/tattu-16000mah-12s-smart-battery-compact-version.html
  - https://grepow.com/uav-battery/15c-16000-12s-lipo-tattu-smart-uav-battery.html
  - https://genstattu.com/ta-plus1-0-15c-16000-12s1p-c-xt90.html
- from search summary: `mass_g`, `dimensions_mm`, `chemistry`, `cells_s`, `capacity_mah`, `c_rating_continuous`, `c_rating_burst`, `connector`, `energy_wh`
- Estimated, derived or conflicting:
  - mass varies 4250-5850 g by version/listing; compact figure used

### spray-hobbywing-pump-5l (spray_system): Hobbywing One-piece brushless water pump 5L (COMBO-PUMP 5L 10A 14S V1)

- Sources:
  - https://www.hobbywing.com/en/products/one-piece-brushless-water-pump-5l105
  - https://www.hobbywing.com/en/Service?page=7
  - https://robocraze.com/products/hobbywing-5l-brushless-water-pump-10a-14s-v1-for-agriculture
- from search summary: `mass_g`, `dimensions_mm`, `pump_lpm`, `mass_empty_g`, `power_v_range`, `power_w`
- Estimated, derived or conflicting:
  - rated power conflicts: 60 W (Hobbywing page) vs 120 W (resellers; may be the 8L figure)
  - ~338 g without wire per reseller

### spray-hobbywing-pump-8l (spray_system): Hobbywing One-piece brushless water pump 8L

- Sources:
  - https://www.hobbywing.com/en/products/one-piece-brushless-water-pump-8l106
  - https://rcdrone.top/products/hobbywing-8l-brushless-water-pump
- from search summary: `mass_g`, `dimensions_mm`, `pump_lpm`, `mass_empty_g`, `power_v_range`, `power_w`
- Estimated, derived or conflicting:
  - another listing: 745 g / 60 W / 0.5 MPa (older version?); a distributor table: 626 g

## ESC layouts and power distribution (added 2026-12-10)

Extra keys: `pdb_integrated` (frame: the bottom plate is a PCB with ESC power pads), `pdb_continuous_a` (that built-in PDB's rating), `pdb_outputs` (number of ESC power pad pairs on a PDB or power module) and `pdb_pad_a` (rating per pad pair).

### esc-tmotor-f45a-single (esc): T-Motor F45A 3-6S BLHeli_32 (single)

- Sources:
  - https://www.getfpv.com/t-motor-f45a-3-6s-blheli-32-esc.html
  - https://team-blacksheep.com/products/prod:f45a_blheli32_1
- from search summary: `mass_g`, `dimensions_mm`, `continuous_a`, `burst_a`, `cell_range`, `firmware`
- Estimated, derived or conflicting:
  - mass_g 10 is a single retailer figure (GetFPV), not on T-Motor's own site

### pdb-matek-fchub-6s (bec_pdb): Matek FCHUB-6S

- Sources:
  - https://www.getfpv.com/matek-fchub-6s-pdb.html
  - https://hobbyking.com/jp_jp/matek-fchub-6s-w-current-sensor-184a-bec-5v-10v.html
- from search summary: `mass_g`, `dimensions_mm`, `input_voltage_range`, `outputs`, `has_current_sensor`, `max_current_a`, `continuous_a`, `pdb_outputs`, `pdb_pad_a`, `mount_pattern_mm`

### frame-dji-f450 (frame): `pdb_integrated`

- Source: https://ardupilot.org/copter/docs/dji-f330-flamewheel.html and the DJI FlameWheel manual (ESCs are soldered to the power pads on the bottom board; insulate every joint and check for shorts).
- from search summary: `pdb_integrated`

### frame-holybro-s500-v2 (frame): `pdb_integrated`, `pdb_continuous_a`

- Source: https://holybro.com/products/s500-v2-kit ("The bottom plate also has a power distribution board (PDB) build-in").
- from search summary: `pdb_integrated`; `pdb_continuous_a` 60 is a reseller figure (60 A continuous, 100 A burst)

### pdb-holybro-60a, pm-holybro-pm06-v2: `pdb_outputs`

- from search summary: 4 ESC outputs each (PM06 V2: "integrated distribution for 4 ESCs"; X500 V2 kit PDB feeds the kit's 4 ESCs)

### fc-jiyi-kpp-v2 (flight_controller): `includes_gps` (added 2026-12-10)

- The K++ V2 kit ships with GPS, LED, PMU and radar modules (see `notes` and the kit listings in `sources`), so a separate GPS part is not needed. The PMU input range could not be verified from a retrievable source; `input_voltage_range` stays as the kit listing (3-12S), which is why the agri example uses a 12S propulsion system and battery.

## Hexacopter frames (added 2026-12-10)

### frame-dji-f550 (frame): DJI Flame Wheel F550 (hexacopter)

- Sources:
  - https://www.amainhobbies.com/dji-flame-wheel-f550-arf-hexacopter-drone-kit-dji-fw550/p235234
  - https://www.getfpv.com/dji-flamewheel-f550-arf-kit.html
  - https://www.modelaviation.com/node/473
  - https://dji.com/pr/newsroom/news/dji-releases-flamewheel-f550-arf-kit
- from search summary: `mass_g`, `wheelbase_mm`, `arm_count`, `max_prop_in`, `max_takeoff_g`, `pdb_integrated`
- Estimated, derived or conflicting:
  - prop size differs between listings (10x4.5, 10x3.8, 8x4.5); `max_prop_in` 10 is the largest listed
  - `max_takeoff_g` 2400 is the top of a retailer's 1200-2400 g range
  - `pdb_integrated`: the F550 uses the same Flame Wheel bottom power board as the F450 (ESCs soldered to the board)

### frame-tarot-680-pro (frame): Tarot 680 PRO folding hexacopter (TL68P00)

- Sources:
  - https://hobbyking.com/tarot-680pro-hexacopter-folding-frame-3k-carbon-kit.html
  - https://www.robotshop.com/uk/tarot-680-pro-folding-hexacopter-frame.html
  - https://st.robu.in/product/tarot-multi-rotor-frame-hexarotor-680pro-tl68p00
- from search summary: `mass_g`, `wheelbase_mm`, `arm_count`, `max_prop_in`, `arm_thickness_mm`, `material`
- Estimated, derived or conflicting:
  - mass_g 810 (net) / 1050 (full) is a single retailer figure
  - `max_prop_in` 13 from Tarot's recommended 12-13 inch props

### pdb-matek-hex (pdb): Matek PDB-HEX 12S

- Sources:
  - https://www.flyingtech.co.uk/wp-content/uploads/2021/03/PDB-HEX_Manual.pdf
  - https://openelab.io/products/mateksys-pdb-hex-12s
- from search summary: `mass_g`, `dimensions_mm`, `input_voltage_range`, `continuous_a`, `max_current_a`, `pdb_outputs`, `mount_pattern_mm`
- Estimated, derived or conflicting:
  - per-pad rating (60 A in one listing) not confirmed in the manual text that was retrievable, so `pdb_pad_a` is null; BEC currents not confirmed
