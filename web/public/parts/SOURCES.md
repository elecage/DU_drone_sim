# Parts catalog sources

Numbers come from manufacturer pages and datasheets where reachable. Where those were not reachable, they come from major retailer or distributor listings that reproduce the spec. This session could not open manufacturer sites directly (network allow-list), so every value was read from web-search result extracts of the pages below. Spot-check critical values (especially thrust tables) against the live pages before relying on them.

Conventions in catalog.json:

- `null` means the value was not found. Nothing was guessed.
- `thrust_table` rows with `"derived": true` were calculated from a published efficiency figure (g/W at rated thrust), not measured.
- `energy_wh` for batteries is nominal voltage x capacity unless the maker states it.
- `price_krw_approx` is null throughout. Prices were not researched.
- `also_fits` marks parts that are usable in another class.
- Agri `motor` entries are integrated propulsion systems (motor, ESC and usually prop). `mass_g` is the combo mass.

## Class `fpv5`

### frame-tbs-source-one-v5 (frame): TBS Source One V5 5"
- https://oscarliang.com/source-one-v5
- https://www.racedayquads.com/products/tbs-source-one-v5-5-freestyle-long-range-frame
- https://www.rotorama.com/product/tbs-source-one-v5-5
- Estimated, derived or conflicting values:
  - mass_g 123.5 is a single retailer figure (RaceDayQuads)
  - max_prop_in 5 taken from the product name (5-inch frame)
  - motor_mount_patterns_mm not found -> null

### frame-impulserc-apex-5 (frame): ImpulseRC Apex 5"
- https://www.getfpv.com/impulserc-apex-5-base-frame-kit.html
- https://www.unmannedtechshop.co.uk/products/impulserc-apex-5-quadcopter-frame
- Estimated, derived or conflicting values:
  - max_prop_in 5 from product name
  - motor_mount_patterns_mm and stack_mounts_mm not found -> null

### frame-iflight-nazgul-evoque-f5-v2 (frame): iFlight Nazgul Evoque F5 V2 frame kit (DeadCat)
- https://shop.iflight.com/Nazgul-Evoque-F5-V2-O4-Frame-Kit-Pro2283
- https://iflight-rc.eu/en/products/nazgul-evoque-f5-v2-frame-kit
- Estimated, derived or conflicting values:
  - max_prop_in 5 from product name

### frame-geprc-mark5 (frame): GEPRC Mark5 (GEP-MK5) Pro 5"
- https://www.racedayquads.com/products/geprc-mark5-pro-5-frame
- https://www.getfpv.com/geprc-mark5-gep-mk5-5-freestyle-frame-black-pro-version.html
- https://newbeedrone.com/products/geprc-gep-mk5-standard-frame
- Estimated, derived or conflicting values:
  - mass_g 130 listed without unit on one retailer page; assumed grams
  - max_prop_in 5 from product name

### motor-tmotor-f60-pro-v-1950kv (motor): T-Motor F60 PRO V 1950KV
- https://store.tmotor.com/goods.php?id=1217
- https://www.ligpower.com/jp/product/f60prov-fpv-motor.html
- https://windriderlabs.com/product/electronics/f60-pro-v-2207-5-5-inch-fpv-racing-drone-motor/
- https://www.team-blacksheep.com/products/prod:tmotor_f60prov_19
- https://www.defiancerc.com/products/t-motor-f60-pro-v-2207-5-motors
- Estimated, derived or conflicting values:
  - thrust_table rows 20/40% (LIGPOWER JP page) and 60/80% (T-Motor store) and 100% (WindRider Labs reproduction of the T-Motor table) were seen via search snippets from different pages; another T-Motor-sourced table shows 20% = 2.7 A / 240.9 g and 100% = 51.5 A / 2029.5 g (likely a different batch or the LV variant)
  - no_load_current_a 1.1 A from retailer listings (LV variant lists 1.19 A @10 V)
  - mount_pattern_mm not found in sources -> null
  - cell_range [6,6] from 'rated voltage 6S' (one retailer lists 5-6S)

### motor-iflight-xing2-2207-1855kv (motor): iFlight XING2 2207 1855KV
- https://shop.iflight.com/xing2-2207-4s-6s-fpv-motor-unibell-pro1464
- https://iflight-rc.eu/en/products/xing2-2207-1855kv-fpv-motor
- https://www.rotorama.com/assets/docs/a7096414bfd47dcb0cecd5ae9a9d2967/46280-1/iflight-xing2-2207-1855kv-manual-en.pdf
- https://www.readymaderc.com/products/details/86757-xing2-2207-fpv-motor-unibell-motor-1855kv
- Estimated, derived or conflicting values:
  - thrust_table has only one row (60%) visible from the iFlight manual via search snippet; column mapping (current A / thrust g / power W) inferred from the 3.59 g/W efficiency column; prop model not visible
  - cell_range [6,6] from 'optimized for 6S' wording

### motor-emax-eco-ii-2207-1900kv (motor): EMAX ECO II 2207 1900KV
- https://shop.emax-usa.com/collections/hot-products/products/eco-ii-2207-brushless-motor-1700kv-1900kv-2400kv
- https://www.getfpv.com/emax-eco-ii-series-2207-motor-1700kv-1900kv-2400kv.html
- https://www.readymaderc.com/products/details/EMAX-ECO-II-2207-Brushless-Motor-1900KV
- Estimated, derived or conflicting values:
  - mass_g 32 is a retailer approximation ('~32g')
  - only the 100% row of the EMAX bench test was found; partial-throttle rows missing

### motor-tmotor-velox-v2207-v2-1950kv (motor): T-Motor VELOX V2207 V2 1950KV
- https://www.getfpv.com/t-motor-velox-v2-v2207-1750kv-1950kv-2550kv-motor.html
- https://brushlessmotorsparade.com/brushless-motor/t-motor-velox-v2207-v2-1950kv
- https://reduxair.com/products/t-motor-velox-v2-v2207-1950kv
- Estimated, derived or conflicting values:
  - internal_resistance_mohm conflicts: 59 mOhm (retailer) vs ~50 mOhm (spec sheet PDF / comparison article)
  - mass_g 35.1-35.3 g across listings (with cable)
  - no thrust table found -> empty; only max thrust point

### prop-gemfan-hurricane-51466 (propeller): Gemfan Hurricane 51466 (3-blade)
- https://www.getfpv.com/gemfan-hurricane-51466-propeller-set-of-4.html
- https://www.kiwiquads.co.nz/product/gemfan-hurricane-51466-propellers/
- Estimated, derived or conflicting values:
  - recommended_motors is a general 5-inch class note, not a manufacturer list
  - one retailer lists 5.2 g (outlier)

### prop-tmotor-t5147 (propeller): T-Motor T5147 (5.1x4.7x3)
- https://www.fpvfaster.com.au/collections/propellers/products/t-motor-t5147-propeller
- https://www.getfpv.com/t-motor-t5147-propeller-set-of-10.html
- Estimated, derived or conflicting values:
  - one listing gives 5 g; 4.4 g used

### prop-hqprop-ethix-s5 (propeller): HQProp Ethix S5 5x4x3
- https://www.fpvfaster.com.au/collections/propellers/products/hqprop-ethix-s5-light-grey-props-set-of-4
- https://www.getfpv.com/hqprop-ethix-s5-light-grey-props-set-of-4.html
- Estimated, derived or conflicting values:
  - recommended_motors is a general class note

### prop-dalprop-cyclone-t5046c (propeller): DALPROP Cyclone T5046C (5x4.6x3)
- https://shop.emax-usa.com/collections/hot-products/products/eco-ii-2207-brushless-motor-1700kv-1900kv-2400kv
- Estimated, derived or conflicting values:
  - diameter/pitch decoded from model code 5046; hub/material not verified

### esc-speedybee-bls-50a-4in1 (esc): SpeedyBee BLS 50A 4-in-1 (30x30)
- https://www.fpvfaster.com.au/collections/esc/products/speedybee-bls-50a-4in1-esc-30-5x30-5mm
- https://www.racedayquads.com/collections/all/products/speedybee-bls-50a-3-6s-30x30-4in1-esc
- https://st.robu.in/?p=1619480
- Estimated, derived or conflicting values:
  - has_current_sensor not stated in sources -> null

### esc-tmotor-f55a-pro-ii-4in1 (esc): T-Motor F55A PRO II 4-in-1
- https://www.getfpv.com/t-motor-f55a-pro-ii-55a-3-6s-blheli32-4-in-1-esc-w-bec.html
- https://www.fpvfaster.com.au/products/t-motor-f55a-pro-ii-4in1-32bit-blheli32-esc
- https://pyrodrone.com/products/t-motor-f55a-pro-ii-55a-3-6s-blheli32-4-in-1-esc
- Estimated, derived or conflicting values:
  - has_current_sensor not stated in sources -> null

### esc-iflight-blitz-e55-4in1 (esc): iFlight BLITZ E55 4-in-1
- https://shop.iflight.com/BLITZ-E55-4-IN-1-2-6S-ESC-Pro1694
- https://iflight-rc.eu/en/products/blitz-e55-4in1-esc
- Estimated, derived or conflicting values: none

### esc-holybro-tekko32-f4-50a-4in1 (esc): Holybro Tekko32 F4 4in1 50A
- https://cdn.shopify.com/s/files/1/0604/5905/7341/files/Holybro_Tekko32_F4_4in1_50A_ESC_spec_7f900ab6-7c29-483f-86a9-260c69b669fd.pdf
- https://www.getfpv.com/electronics/electronic-speed-controllers-esc/holybro-tekko32-50a-4-6s-am32-4-in-1-esc-30-5x30-5-f4-mcu.html
- https://openelab.io/products/holybro-tekko32-f4-50a
- Estimated, derived or conflicting values:
  - dimensions conflict: 48x37x6 vs 45x37x6 mm

### fc-speedybee-f405-v4 (flight_controller): SpeedyBee F405 V4 (30x30)
- https://betaflight.com/docs/wiki/boards/current/SPEEDYBEEF405V4
- https://oscarliang.com/speedybee-f405-v4/
- https://www.getfpv.com/discontinued/speedybee-f405-v4-flight-controller-30x30.html
- https://www.racedayquads.com/products/speedybee-f405-v4-3-6s-30x30-flight-controller
- https://ardupilot.org/plane/docs/common-speedybeef4-v3.html
- Estimated, derived or conflicting values:
  - BEC currents (3 A each) from one retailer ('3A 5V and 9V BECs')
  - UART count not found -> null

### fc-holybro-kakute-h7-v2 (flight_controller): Holybro Kakute H7 V2
- https://docs.px4.io/main/en/flight_controller/kakuteh7v2.html
- https://ardupilot.org/copter/docs/common-holybro-kakuteh7-v2.html
- Estimated, derived or conflicting values:
  - 5 V BEC: PX4 docs 2 A continuous vs ArduPilot docs 1.5 A max
  - firmware_support lists only firmwares whose docs were checked (Betaflight target not verified here)

### fc-matek-h743-slim-v3 (flight_controller): Matek H743-SLIM V3
- https://www.mateksys.com/?p=7837
- https://www.getfpv.com/mateksys-h743-slim-v3-flight-controller.html
- Estimated, derived or conflicting values:
  - input_voltage_range and BEC current not found -> null

### batt-tattu-rline-v5-1200-6s (battery): Tattu R-Line V5.0 1200mAh 6S 150C
- https://www.getfpv.com/tattu-r-line-version-5-0-1200mah-6s1p-150c-lipo-battery.html
- https://www.progressiverc.com/products/tattu-r-line-v5-6s-1200mah-150c
- https://rotorvillage.ca/tattu-r-line-v5-0-1200mah-6s-150c-lipo-xt60/
- Estimated, derived or conflicting values:
  - energy_wh derived = 22.2 V x 1.2 Ah
  - height 34 vs 32 mm across listings

### batt-cnhl-black-1100-6s-100c (battery): CNHL Black Series 1100mAh 6S 100C
- https://www.racedayquads.com/products/cnhl-black-series-22-2v-6s-1100mah-100c-lipo-battery-xt60
- https://chinahobbyline.com/shop/detail/277
- Estimated, derived or conflicting values:
  - energy_wh derived = 22.2 V x 1.1 Ah
  - some listings 205 g

### batt-tattu-rline-v3-1550-4s (battery): Tattu R-Line V3.0 1550mAh 4S 120C
- https://www.progressiverc.com/tattu-r-line-v3-4s-1550mah-120c.html
- https://www.racedayquads.com/products/tattu-r-line-version-3-0-1550mah-14-8v-120c-4s1p-lipo-battery-pack-with-xt60-plug
- Estimated, derived or conflicting values:
  - energy_wh derived = 14.8 V x 1.55 Ah
  - mass 167-181 g across listings; 177 g used
  - burst rating unclear (240C quoted alongside a 130C label) -> null

### gps-matek-m10q-5883 (gps): Matek M10Q-5883
- https://openelab.io/products/matek-m10q-5883-gps-compass
- https://www.racedayquads.com/products/matek-m10q-5883-gnss-compass
- Estimated, derived or conflicting values: none

### fpvcam-caddx-ratel-2 (fpv_camera): Caddx Ratel 2 (1/1.8" 1200TVL)
- https://www.getfpv.com/caddx-ratel-2-micro-starlight-1200tvl-low-latency-fpv-camera.html
- https://www.readymaderc.com/products/details/86888-caddx-ratel-2-starlight-analog-camera-black-with-2-1-lens
- Estimated, derived or conflicting values:
  - one retailer lists 4.5-36 V input

### fpvcam-runcam-phoenix-2 (fpv_camera): RunCam Phoenix 2 (1000TVL)
- https://oscarliang.com/runcam-phoenix-2
- https://www.racedayquads.com/products/runcam-phoenix-2-1000tvl-16-9-4-3-ntsc-pal-cmos-micro-fpv-camera
- Estimated, derived or conflicting values:
  - power_w derived from 200 mA @5 V (=1.0 W) and 85 mA @12 V (=1.02 W)
  - latency_ms 25 is an upper bound ('<25 ms')

### vtx-dji-o3-air-unit (vtx): DJI O3 Air Unit
- https://www.dji.com/o3-air-unit/info
- https://store.dji.com/product/dji-o3-air-unit
- https://www.getfpv.com/fpv/video-transmitters/dji-o3-air-unit.html
- Estimated, derived or conflicting values:
  - power_w not published as absolute figure -> null
  - output_mw left null (only EIRP limits published)

### vtx-dji-o4-air-unit-pro (vtx): DJI O4 Air Unit Pro
- https://www.dji.com/o4-air-unit/specs
- https://store.dji.com/product/dji-o4-air-unit-pro?vid=180741
- https://cliftoncameras.co.uk/uploads/specifications/DJI%20O4%20Air%20Unit%20Pro%20Specifications.pdf
- Estimated, derived or conflicting values:
  - input voltage and power draw not captured from DJI spec page -> null

### vtx-walksnail-avatar-hd-pro-kit (vtx): Walksnail (Caddx) Avatar HD Pro Kit (dual antenna)
- https://www.caddxfpv.com/products/walksnail-avatar-hd-pro-kit-dual-antenna
- https://www.getfpv.com/walksnail-avatar-hd-pro-kit-32gb-w-gyro.html
- Estimated, derived or conflicting values:
  - mass conflicts: 15.4 g (Caddx table) vs 17.6 g (retailer, VTX+gyro kit)

### vtx-tbs-unify-pro32-hv (vtx): TBS Unify Pro32 HV (MMCX)
- https://www.progressiverc.com/media/tbs-unify-pro32-manual.pdf
- https://team-blacksheep.com/products/prod:unifypro32_hv
- https://www.getfpv.com/fpv/video-transmitters/tbs-unify-pro32-5-8ghz-video-transmitter.html
- Estimated, derived or conflicting values:
  - output levels listed by one retailer (others say 800 mW or 1000 mW max)
  - analog latency not applicable/published -> null

### rx-radiomaster-rp1-v2 (receiver): RadioMaster RP1 V2 ELRS 2.4 GHz Nano
- https://cdn.shopify.com/s/files/1/0609/8324/7079/files/RP1_User_Manual.pdf
- https://www.racedayquads.com/products/radiomaster-rp1-v2-2-4ghz-elrs-nano-receiver
- https://amainhobbies.com/radiomaster-rp1-v2-expresslrs-elrs-2.4ghz-nano-receiver-rm-hp0157.rx-rp1-v2/p1587084
- Estimated, derived or conflicting values:
  - telemetry_mw 10 from a single retailer

### rx-betafpv-elrs-nano (receiver): BETAFPV ELRS Nano Receiver 2.4G
- https://betafpv.com/products/elrs-nano-receiver
- Estimated, derived or conflicting values: none

### rx-tbs-crossfire-nano (receiver): TBS Crossfire Nano RX
- https://team-blacksheep.com/products/prod:crossfire_nano_rx
- https://betafpv.com/products/tbs-crossfire-nano-receiver
- Estimated, derived or conflicting values: none

## Class `mid`

### frame-holybro-x500-v2 (frame): Holybro X500 V2
- https://holybro.com/products/x500-v2-kits
- https://www.getfpv.com/holybro-x500-v2-frame-kit.html
- https://docs.px4.io/v1.15/en/frames_multicopter/holybro_x500V2_pixhawk5x
- Estimated, derived or conflicting values: none

### frame-holybro-s500-v2 (frame): Holybro S500 V2
- https://holybro.com/products/s500-v2-development-kit
- https://docs.px4.io/v1.14/en/frames_multicopter/holybro_s500_v2_pixhawk4.html
- https://www.mybotshop.de/Holybro-S500-V2-Kit-ARF_3
- Estimated, derived or conflicting values:
  - mass_g 782 is kit weight (may include motors/ESCs) - frame-only weight not found

### frame-holybro-x650 (frame): Holybro X650 (V2) frame
- https://docs.holybro.com/drone-development-kit/x650-development-kit/overview
- https://rcdrone.top/products/holybro-x650-development-drone-kit
- https://www.unmannedtechshop.co.uk/products/holybro-x650-v2-quadcopter-frame-kit
- Estimated, derived or conflicting values:
  - max_prop_in 15 inferred from the included Gemfan 1555 (15x5.5) props
  - max_takeoff_g 6300 from a retailer listing ('achieved at 70% throttle')
  - frame-only mass not found -> null (kit listed ~2000 g)

### frame-tarot-650-sport (frame): Tarot 650 Sport (TL65S01)
- https://readymaderc.com/products/details/86704-tarot-tl65s01-650-sport-carbon-quad-frame-w-retracting-gear
- https://rcdrone.top/fa/products/tarot-650-sport-quadcopter-frame-tl65s01-fa
- Estimated, derived or conflicting values:
  - wheelbase_mm 600 is what two retailers list despite the '650' name; one listing calls it 'shaft diameter'
  - max prop size, arm tube and motor mount not found -> null

### frame-tarot-ironman-650 (frame): Tarot Iron Man 650 (TL65B01)
- https://hobbyking.com/en_us/tarot-fy650-iron-man-650-quad-copter-carbon-kit-tl65b01.html
- https://www.desertcart.tw/products/13568898-tarot-650.md
- Estimated, derived or conflicting values:
  - max_prop_in left null because the only published value (10-11") is doubtful

### frame-dji-f450 (frame): DJI Flame Wheel F450
- https://www.bhphotovideo.com/c/product/1272299-REG/dji_cp_fq_000002_f450_arf_kit_with.html
- https://www.getfpv.com/discontinued/dji-flamewheel-f450-basic-kit.html
- https://www.amainhobbies.com/dji-flame-wheel-f450-arf-quadcopter-drone-kit-dji-fw450/p235232
- Estimated, derived or conflicting values:
  - max_takeoff_g = top of DJI's recommended range, not a structural limit

### motor-tmotor-air2216-ii-kv920 (motor): T-Motor AIR2216 II KV920 (Air Gear 450 II)
- https://store.tmotor.com/goods.php?id=1220
- https://www.ligpower.com/cn/product/air-gear-450II-combo-set.html
- https://cdn.robotshop.com/media/T/Tmo/RB-Tmo-266/pdf/ligpower_airgear_450ii_combo_set_multi_rotor_uav_p_datasheet.pdf
- https://store.tmotor.com/product/air-gear-450II-combo-set.html
- Estimated, derived or conflicting values:
  - 60-90% rows of the table not retrieved
  - 50% row rpm/power not retrieved
  - cell_range [4,4] from 'rated voltage 4S'

### motor-holybro-2216-kv920 (motor): Holybro 2216 KV920 (X500 V2 / S500 V2 kit motor)
- https://www.flyingtech.co.uk/product/holybro-brushless-motor-2216-920kv-cw-ccw/
- https://holybro.com/products/x500-v2-kits
- Estimated, derived or conflicting values:
  - cell_range [3,4] from a third-party listing

### motor-tmotor-mn3508-kv380 (motor): T-Motor MN3508 KV380
- https://store.tmotor.com/product/mn3508-motor-navigator-type.html
- https://store.tmotor.com/goods.php?id=354
- https://zbotic.in/product/t-motor-mn3508-kv380-brushless-motor-for-drone/
- https://rcdrone.top/products/t-motor-mn3508-kv380-kv580-kv7
- Estimated, derived or conflicting values:
  - max_current_a 14 from a retailer (cell label garbled); consistent with 13.3 A table max
  - cell_range [3,6] from retailer title '3-6S'
  - 4S (14.8 V) rows omitted because the snippet values were inconsistent

### motor-tmotor-mn4014-kv330 (motor): T-Motor MN4014 KV330
- https://store.tmotor.com/product/mn4014-kv330-motor-navigator-type.html
- https://www.ligpower.com/jp/product/mn4014-kv330-motor-navigator-type.html
- https://www.flyingtech.co.uk/product/t-motor-mn4014-330kv-brushless-motor-for-holybro-x650-cw-ccw
- Estimated, derived or conflicting values:
  - mass conflicts: 171 g incl. cable / 150 g w/o (reseller page, possibly copied from KV400 report) vs 149 g (FlyingTech)
  - idle current (a garbled listing shows 1.3 A @10 V) left null
  - max_thrust_g left null: 2.6 kg vs 3.3 kg quoted for P17x5.8; table max is 1920 g with 15x5
  - mount pattern conflicting (S800 3-hole vs 25x25) -> null

### prop-holybro-1045 (propeller): Holybro 1045 propeller (X500/S500)
- https://www.readymaderc.com/products/details/87244-holybro-1045-propeller-set-2cw-2ccw-x500-s500-spare-parts
- https://www.unmannedtechshop.co.uk/products/holybro-1045-propeller-set-for-s500-x500-pack-of-4
- Estimated, derived or conflicting values:
  - mass_g ~12 g per blade from a single seller

### prop-tmotor-t1045 (propeller): T-Motor T1045 (Air Gear 450 II)
- https://store.tmotor.com/goods.php?id=1220
- Estimated, derived or conflicting values:
  - diameter/pitch decoded from model code 1045

### prop-tmotor-15x5-cf (propeller): T-Motor 15x5 CF (P15x5 polished)
- https://store.tmotor.com/goods.php?id=381
- https://uk.robotshop.com/products/t-motor-15-5-carbon-fiber-propeller-pair
- Estimated, derived or conflicting values:
  - retailers list 22.8 g and 26.5 g per blade
  - hub description is generic

### esc-hobbywing-xrotor-40a (esc): Hobbywing XRotor 40A (APAC)
- https://hobbywing.com/en/products/xrotor-40a122
- https://rcdrone.top/products/hobbywing-xrotor-40a-esc
- https://www.readymaderc.com/products/details/85497-hobbywing-xrotor-40a-2-6s-opto-esc-for-multirotor
- Estimated, derived or conflicting values:
  - specs are from resellers (official page values not captured)
  - has_current_sensor false assumed (none mentioned)

### esc-tmotor-air-40a (esc): T-Motor AIR 40A
- https://uk.robotshop.com/products/t-motor-40a-air-multirotor-esc
- https://store.tmotor.com/goods.php?id=368
- Estimated, derived or conflicting values:
  - weight/dimensions identical to Hobbywing XRotor 40A listing - verify
  - has_current_sensor false assumed

### esc-tmotor-flame-60a-12s (esc): T-Motor FLAME 60A 12S (V2)
- https://store.tmotor.com/product/flame-60a-12s-V2-esc.html
- https://www.worldronemarket.com/product/t-motor-flame-60a-12s/
- https://upgraderc.com/products/flame-60a-hv-12s-waterproof-esc
- Estimated, derived or conflicting values:
  - mass/dimensions from reseller (HV version)
  - has_current_sensor false assumed

### esc-holybro-blheli-s-20a (esc): Holybro BLHeli_S 20A (X500 V2 kit ESC)
- https://www.flyingtech.co.uk/product/holybro-blheli-s-esc-20a-2-4s-speed-controller/
- Estimated, derived or conflicting values:
  - 20 A / 2-4S only from the product title
  - has_current_sensor false assumed

### fc-holybro-pixhawk-6c (flight_controller): Holybro Pixhawk 6C
- https://docs.holybro.com/autopilot/pixhawk-6c/technical-specification
- https://docs.px4.io/v1.16/en/flight_controller/pixhawk6c.html
- Estimated, derived or conflicting values:
  - uarts 5 = TELEM1-3 + GPS1-2 per PX4 mapping (debug console excluded)
  - input range differs by doc version (4.1-5.7 V operational in v1.16)

### fc-holybro-pixhawk-6x (flight_controller): Holybro Pixhawk 6X (Rev 8, standard baseboard)
- https://docs.px4.io/v1.16/en/flight_controller/pixhawk6x
- https://docs.px4.io/v1.14/en/flight_controller/pixhawk6x.html
- Estimated, derived or conflicting values:
  - mass_g 74 derived = 23 g module + 51 g standard baseboard (from v1.14 docs)
  - mcu not captured from sources -> null
  - uarts 5 inferred from PX4 TELEM/GPS mapping

### fc-cubepilot-cube-orange-plus (flight_controller): CubePilot Cube Orange+ (with carrier)
- https://docs.px4.io/v1.16/en/flight_controller/cubepilot_cube_orangeplus.html
- https://ardupilot.org/copter/docs/common-thecubeorange-overview.html
- Estimated, derived or conflicting values:
  - mass not found -> null

### batt-tattu-5200-4s-35c (battery): Tattu 5200mAh 4S 35C (G-Tech) XT60
- https://www.readymaderc.com/products/details/tattu-5200mah-4s1p-35c-xt60
- https://www.grepow.com/uav-battery/tattu-g-tech-4s-5200mah-14-8v-35c-lipo-drone-battery.html
- https://pyrodrone.com/collections/in-stock-items-only/products/tattu-5200mah-14-8v-35c-4s1p-lipo-battery-pack-with-xt60-plug-1
- Estimated, derived or conflicting values:
  - energy_wh derived = 14.8 V x 5.2 Ah
  - mass 422-436.5 g across listings

### batt-tattu-10000-6s-25c (battery): Tattu 10000mAh 6S 25C
- https://robokits.co.in/batteries-chargers/tattu-battery/tattu-10000mah-6s-25c-22.2v-lipo-battery?cPath=&
- https://www.gensace.de/tattu-plus-10000mah-22-2v-25c-6s1p-lipo-battery-pack-with-as150-xt150-plug.html
- Estimated, derived or conflicting values:
  - energy_wh derived = 22.2 V x 10 Ah
  - mass 1350-1517 g depending on variant

### batt-tattu-plus-16000-6s-15c (battery): Tattu Plus 16000mAh 6S 15C (smart)
- https://www.getfpv.com/tattu-plus-16000mah-22-2v-15c-6s-lipo-smart-battery-pack.html
- https://www.gensace.de/tattu-plus-16000mah-22-2v-15c-6s1p-lipo-battery-pack-with-as150-xt150-plug.html
- Estimated, derived or conflicting values:
  - energy_wh derived = 22.2 V x 16 Ah
  - user manual lists 1932 g / 203x82x70 mm

### gps-holybro-micro-m10 (gps): Holybro Micro M10 GPS (with case)
- https://docs.holybro.com/gps-and-rtk-system/m8n-m9n-m10-gps/micro-m10-m9n-gps/overview
- https://holybro.com/products/micro-m10-m9n-gps
- https://www.readymaderc.com/products/details/87169-holybro-micro-m10-gps-ist8310
- Estimated, derived or conflicting values: none

### gps-holybro-m10-standard (gps): Holybro M10 GPS (standard, 10-pin)
- https://www.readymaderc.com/products/details/87167-holybro-m10-gps-with-standard-10-pin-connector-ist8308
- https://openelab.io/products/holybro-gps-m10
- Estimated, derived or conflicting values:
  - constellation list assumed same as Micro M10 (same receiver family)

### gps-holybro-h-rtk-f9p-helical (gps): Holybro H-RTK F9P Helical
- https://www.getfpv.com/electronics/autopilot-systems/holybro-h-rtk-f9p-helical.html
- https://ardupilot.org/copter/docs/common-holybro-rtk-f9p.html
- https://docs.holybro.com/gps-and-rtk-system/f9p-h-rtk-series/standard-f9p-uart/specification-and-comparison
- Estimated, derived or conflicting values:
  - constellations are the generic F9P set, not quoted from the Holybro page
  - GetFPV listing had template text; 49 g treated with caution

### gps-cubepilot-here3plus (gps): CubePilot Here3+
- https://www.getfpv.com/cubepilot-here3-can-gnss-gps-module-w-istand.html
- https://uk.robotshop.com/products/cubepilot-here3-gps-module-istand
- Estimated, derived or conflicting values: none

### pm-holybro-pm02-v3 (bec_pdb): Holybro PM02 V3 (analog power module)
- https://docs.px4.io/main/en/power_module/holybro_pm02.html
- Estimated, derived or conflicting values: none

### pm-holybro-pm06-v2 (bec_pdb): Holybro PM06 V2 (micro power module / PDB)
- https://docs.px4.io/v1.16/en/power_module/holybro_pm06_pixhawk4mini_power_module.html
- https://cdn.shopify.com/s/files/1/0604/5905/7341/files/PM06V2-14S_Power_Module__Manual.pdf
- Estimated, derived or conflicting values:
  - output v 5.2 = midpoint of 5.1-5.3 V

### gimbal-siyi-a8-mini (gimbal_camera): SIYI A8 mini
- https://siyi.biz/en/product/tri-axis-single-camera-gimbal/a8-mini/spec/
- https://www.manualslib.com/manual/3251738/Siyi-A8-Mini.html?page=18
- https://www.readymaderc.com/products/details/87067-siyi-a8-mini-4k-8mp-ultra-hd-6x-digital-zoom-gimbal-camera
- Estimated, derived or conflicting values:
  - power_v / power_w not captured from official spec -> null

### gimbal-siyi-zr10 (gimbal_camera): SIYI ZR10
- https://siyi.biz/en/product/tri-axis-single-camera-gimbal/zr10/spec/
- https://www.mybotshop.de/SIYI-ZR10-Gimbal-Camera_2
- Estimated, derived or conflicting values:
  - power_w 5 and mass 381 g from reseller listing
  - power_v not captured -> null

### gimbal-siyi-zt6 (gimbal_camera): SIYI ZT6 (thermal + visible)
- https://siyi.biz/en/product/tri-axis-multi-sensor-gimbal-pod/zt6/spec/
- https://siyi.biz/en/product/tri-axis-multi-sensor-gimbal-pod/zt6/
- Estimated, derived or conflicting values:
  - thermal lens focal length conflicts (19 mm page vs 13 mm manual)
  - interface not captured -> null

### gimbal-siyi-zt30 (gimbal_camera): SIYI ZT30 (4-sensor pod)
- https://siyi.biz/en/product/tri-axis-multi-sensor-gimbal-pod/zt30/spec/
- https://www.mybotshop.de/SIYI-ZT30_1
- Estimated, derived or conflicting values:
  - 30x/180x zoom figure from a retailer
  - sensor list paraphrased from product name ('multi-sensor pod')
  - interface not captured -> null

### rx-radiomaster-er6 (receiver): RadioMaster ER6 ELRS 2.4 GHz PWM (6ch)
- https://radiomasterrc.com/products/er6-2-4ghz-elrs-pwm-receiver
- https://hobbyking.com/en_us/radiomaster-er6-fcc-2-4ghz-6ch-elrs-pwm-receiver-w-dual-antenna.html
- Estimated, derived or conflicting values: none

## Class `agri`

### frame-eft-e416p (frame): EFT E416P 16L (4-axis)
- https://www.hnhcart.com/products/eft-e416p-16l-4-axis-agricultural-drone-frame
- https://bharatskytech.com/product/eft-e416p-16l-agricultural-drone-frame/
- https://www.3dxr.co.uk/multirotor-c3/multirotor-frames-c97/eft-e416p-16l-agricultural-crop-sprayer-drone-frame-kit-p4303
- Estimated, derived or conflicting values:
  - max_prop_in 34 from one listing (another recommends 30")
  - material not quoted -> generic description
  - all figures are reseller listings

### frame-eft-e616p (frame): EFT E616P 16L (6-axis)
- https://druav.com/products/eft-e616p-agriculture-drone
- https://bharatskytech.com/product/eft-e616p-16l-agricultural-drone-frame/
- https://kspelectronics.in/product/eft-e616p-16l-hexacopter-agriculture-spraying-drone-precision-farming-with-advanced-drone-technology/
- Estimated, derived or conflicting values:
  - wheelbase conflicts: 1362 / 1628 / 1644 mm across listings
  - mass 6.41 vs 6.5 kg

### frame-eft-e420p (frame): EFT E420P 20L (4-axis)
- https://rc-wing.com/products/eft-e420-4-axis-20l-drone
- https://bharatskytech.com/product/eft-e420p-20l-agricultural-drone-frame/
- https://rcdrone.top/products/eft-e420p-agriculture-drone
- Estimated, derived or conflicting values:
  - max_prop_in 42 = upper end of '40-42 inch' recommendation from one source
  - frame mass 6.55 kg vs 5.14 kg (14S variant)

### frame-eft-z30 (frame): EFT Z30 30L (4-axis, complete airframe)
- https://flycaststore.com/30l-agriculture-drone-eft-z30/
- https://www.rotorxpress.com/product/eft-z30-30l-agriculture-drone-4-axis-30kg-30l-agricultural-uav-large-capacity-pesticide-spraying-aircraft-automatic-seeding-for-spraying-fruit-trees-basic-set
- https://dronezoid.com/product/eft-z30-4-axis-30kg-30l-agricultural-drone-with-camera-and-transmitter-for-spraying-fruit-trees/
- Estimated, derived or conflicting values:
  - mass_g includes the integrated power system (not a bare frame)

### motor-hobbywing-x8-100kv (motor): Hobbywing XRotor X8 integrated system (100KV, 80A ESC)
- https://www.hobbywing.com/en/uploads/file/20240416/6b4aff6a588836c29c6345663608c21f.pdf
- https://www.worldronemarket.com/product/hobbywing-xrotor-x8-system/
- https://multirotors.store/products/xrotor-x8-system
- https://hobbywinguav.com/product/x8-8120-100kv/
- https://elecfy.in/product/hobbywing-xrotor-x8-motor-and-x8-3090-or-3011-folding-propeller-combo-kit-cw/
- Estimated, derived or conflicting values:
  - table rows 45/51/66% from World Drone Market, 100% from Multirotors.store (both reproduce the Hobbywing 48 V table; a Hobbywing manual labels the same data '29 inch')
  - max_power_w 2490 from a reseller
  - stator '8120' from 81x20 mm stator listing

### motor-hobbywing-x9-plus (motor): Hobbywing XRotor X9 Plus integrated system (150A FOC)
- https://www.hobbywing.com/en/products/xrotor-x9-plus112
- https://www.hobbywing.com/en/uploads/file/20260707/26771acb46fcf6f0be0892bf945c1af2.pdf
- https://www.hobbywing.com/en/uploads/file/20231229/8706a696d9efa2ed7ed62e900422ea80.pdf
- https://openelab.io/products/hobbywing-x9-plus-thrust-system
- Estimated, derived or conflicting values:
  - 42-57% rows are rounded ('about') thrust values from a search summary of the Hobbywing table
  - 69% row from a different Hobbywing page than 81/90% rows
  - no 100% row published in what was found; 90% row (27.7 kg) slightly exceeds the 27 kg rating
  - KV conflicts: 100 (X9 Plus) vs 110 (original X9)
  - stator '9620' from 96x20 mm

### motor-tmotor-a8-kv115 (motor): T-Motor A8 modular propulsion (KV115, 14S FOC 100A, MF3119P)
- https://uav-en.tmotor.com/2024/a_series_0726/1215.html
- https://store.tmotor.com/product/a8-uav-modular-propulsion-kit.html
- https://www.3dxr.co.uk/multirotor-c3/drone-arm-sets-c283/t-motor-a8-kv115-mf3119p-props-modular-propulsion-system-p6152
- Estimated, derived or conflicting values:
  - 6000 g / 674 W point DERIVED from published 8.9 g/W at 6 kg (voltage/current/throttle unknown)
  - 80% row values are approximate ('about') from a search summary of the T-Motor 54 V table
  - stator '8120' from 81x20 mm

### motor-tmotor-a10-kv120 (motor): T-Motor A10 modular propulsion (KV120, MF3424P)
- https://uav-en.tmotor.com/2024/a_series_0801/1219.html
- https://druav.com/products/t-motor-a10-modular-propulsion-system-a10-motor-foc-100a-esc-34-propeller-for-uav-drones
- https://uav-en.tmotor.com/Multirotor/PropulsionSystem/a_series/
- Estimated, derived or conflicting values:
  - 11000 g / 1447 W point DERIVED from published 7.6 g/W at 11 kg
  - mass 1550 g official vs 1520 g reseller
  - stator '9915' from 99x15 mm

### motor-tmotor-a10l-kv110 (motor): T-Motor A10L modular propulsion (KV110, MF3628P)
- https://uav-en.tmotor.com/2024/a_series_0801/1220.html
- https://uav-en.tmotor.com/Multirotor/PropulsionSystem/a_series/
- Estimated, derived or conflicting values:
  - 13000 g / 1781 W point DERIVED from published 7.3 g/W at 13 kg
  - ESC rating conflicts 200A vs 100A
  - stator '9919' from 99x19 mm

### prop-tmotor-mf3119p (propeller): T-Motor MF3119P polymer folding
- https://store.tmotor.com/product/mf3119p-polymer-folding-prop.html
- https://cdn.robotshop.com/media/T/Tmo/RB-Tmo-362/pdf/ligpower_polymer_folding_propellers_mf3119p_2pcs_p_datasheet.pdf
- Estimated, derived or conflicting values: none

### prop-hobbywing-mfp-36x19 (propeller): Hobbywing MFP 36x19.0 (36190) folding
- https://www.hobbywing.com/en/uploads/file/20260104/31eb10feb0f2b54ccb7b2e23700c6485.pdf
- Estimated, derived or conflicting values:
  - blade mass seems low for 36"; verify against physical part

### prop-hobbywing-3090 (propeller): Hobbywing 3090 folding (X8)
- https://elecfy.in/product/hobbywing-xrotor-x8-motor-and-x8-3090-or-3011-folding-propeller-combo-kit-cw/
- Estimated, derived or conflicting values:
  - diameter/pitch decoded from model code 3090

### fc-jiyi-kpp-v2 (flight_controller): JIYI K++ V2 (agricultural)
- https://www.worldronemarket.com/product/jiyi-k-v2-flight-controller/
- https://robu.in/product/jiyi-k-v2-flight-controller-kit/
- https://rcdrone.top/products/jiyi-k-v2-flight-control
- Estimated, derived or conflicting values:
  - input range from a reseller kit listing; most fields unknown

### batt-tattu-3-14s-22000-25c (battery): Tattu 3.0 14S 22000mAh 53.2V 25C (smart, HV)
- https://www.grepow.com/uav-battery/tattu-3-0-14s-22000mah-53-2v-25c-lipo-smart-drone-battery-pack.html
- Estimated, derived or conflicting values: none

### batt-tattu-pro-14s-22000-25c (battery): Tattu Pro 14S 22000mAh 51.8V 25C (smart, AS150U-F)
- https://www.nextfpv.com/products/tattu-pro-22000mah-51-8v-25c-14s1p-lipo-smart-battery-pack-with-as150u-f-plug
- https://www.worldronemarket.com/product/tattu-pro-22000mah-25c-14s1p-battery/
- Estimated, derived or conflicting values:
  - mass 7350 g vs ~7200 g across retailers

### batt-tattu-3-14s-28000-25c (battery): Tattu 3.0 14S 28000mAh 25C (smart)
- https://www.grepow.com/uav-battery/tattu-3-0-14s-28000mah-53-2v-25c-lipo-smart-drone-battery.html
- https://www.gensace.de/tattu-3-0-28000mah-51-8v-25c-14s1p-hv-lipo-battery-pack-with-molex-plug.html
- Estimated, derived or conflicting values:
  - energy_wh 1489.6 is for the 53.2 V HV version (51.8 V version = 1450.4 Wh, derived)
  - burst 50C from one source

### batt-tattu-plus-12s-16000-15c (battery): Tattu Plus 1.0 12S 16000mAh 15C (compact, smart)
- https://www.grepow.com/battery-news/tattu-16000mah-12s-smart-battery-compact-version.html
- https://grepow.com/uav-battery/15c-16000-12s-lipo-tattu-smart-uav-battery.html
- https://genstattu.com/ta-plus1-0-15c-16000-12s1p-c-xt90.html
- Estimated, derived or conflicting values:
  - mass varies 4250-5850 g by version/listing; compact figure used

### spray-hobbywing-pump-5l (spray_system): Hobbywing One-piece brushless water pump 5L (COMBO-PUMP 5L 10A 14S V1)
- https://www.hobbywing.com/en/products/one-piece-brushless-water-pump-5l105
- https://www.hobbywing.com/en/Service?page=7
- https://robocraze.com/products/hobbywing-5l-brushless-water-pump-10a-14s-v1-for-agriculture
- Estimated, derived or conflicting values:
  - rated power conflicts: 60 W (Hobbywing page) vs 120 W (resellers; may be the 8L figure)
  - ~338 g without wire per reseller

### spray-hobbywing-pump-8l (spray_system): Hobbywing One-piece brushless water pump 8L
- https://www.hobbywing.com/en/products/one-piece-brushless-water-pump-8l106
- https://rcdrone.top/products/hobbywing-8l-brushless-water-pump
- Estimated, derived or conflicting values:
  - another listing: 745 g / 60 W / 0.5 MPa (older version?); a distributor table: 626 g
