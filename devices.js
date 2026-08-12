const DEVICES = [
    // === 14 thiet bi tu CSV (co col) ===
    { device_id: 'dishwasher',      device_name: 'Máy rửa bát',         device_type: 'kitchen',         max_power: 2500, location: 'Bếp',          col: 4 },
    { device_id: 'furnace_1',       device_name: 'Lò sưởi 1',           device_type: 'heating',         max_power: 3000, location: 'Phòng khách',   col: 5 },
    { device_id: 'furnace_2',       device_name: 'Lò sưởi 2',           device_type: 'heating',         max_power: 3000, location: 'Phòng ngủ',     col: 6 },
    { device_id: 'home_office',     device_name: 'Phòng làm việc',      device_type: 'other',           max_power: 500,  location: 'Phòng làm việc', col: 7 },
    { device_id: 'fridge',          device_name: 'Tủ lạnh',             device_type: 'kitchen',         max_power: 200,  location: 'Bếp',          col: 8 },
    { device_id: 'wine_cellar',     device_name: 'Tủ rượu',            device_type: 'kitchen',         max_power: 150,  location: 'Tủ rượu',      col: 9 },
    { device_id: 'garage_door',     device_name: 'Cửa garage',          device_type: 'other',           max_power: 500,  location: 'Garage',        col: 10 },
    { device_id: 'kitchen_12',      device_name: 'Bếp khu vực 12',      device_type: 'kitchen',         max_power: 1500, location: 'Bếp',          col: 11 },
    { device_id: 'kitchen_14',      device_name: 'Bếp khu vực 14',      device_type: 'kitchen',         max_power: 1500, location: 'Bếp',          col: 12 },
    { device_id: 'kitchen_38',      device_name: 'Bếp khu vực 38',      device_type: 'kitchen',         max_power: 1500, location: 'Bếp',          col: 13 },
    { device_id: 'barn',            device_name: 'Kho',                 device_type: 'other',           max_power: 1000, location: 'Kho',           col: 14 },
    { device_id: 'well',            device_name: 'Máy bơm nước',        device_type: 'other',           max_power: 1500, location: 'Ngoài nhà',     col: 15 },
    { device_id: 'microwave',       device_name: 'Lò vi sóng',          device_type: 'kitchen',         max_power: 1200, location: 'Bếp',          col: 16 },
    { device_id: 'living_room',     device_name: 'Phòng khách',         device_type: 'other',           max_power: 800,  location: 'Phòng khách',   col: 17 },
    // === 5 thiet bi chi co trong setup_db (khong co CSV col) ===
    { device_id: 'living_room_ac',  device_name: 'Máy lạnh Phòng Khách', device_type: 'air_conditioner', max_power: 2500, location: 'Phòng khách',   col: null },
    { device_id: 'bedroom_ac',      device_name: 'Máy lạnh Phòng Ngủ',    device_type: 'air_conditioner', max_power: 2000, location: 'Phòng ngủ',     col: null },
    { device_id: 'washing_machine', device_name: 'Máy giặt',              device_type: 'washing_machine', max_power: 2000, location: 'Vệ sinh',       col: null },
    { device_id: 'fan',             device_name: 'Quạt điện',             device_type: 'fan',             max_power: 200,  location: 'Phòng khách',   col: null },
    { device_id: 'light',           device_name: 'Đèn LED',               device_type: 'light',           max_power: 100,  location: 'Phòng khách',   col: null },
];

module.exports = DEVICES;
