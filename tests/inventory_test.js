const { Builder, By, until } = require('selenium-webdriver');
const { assert } = require('chai');
const chrome = require('selenium-webdriver/chrome'); 
// Ya no necesitamos fs, path u os, ya que no escribiremos en el disco.

// --- CONFIGURACIÓN DE RUTAS Y TIEMPOS ---
const targetUrl = 'http://127.0.0.1:3000'; 
const TIMEOUT = 35000; 
const DRIVER_TIMEOUT = 10000; 

/**
 * Captura la pantalla y devuelve la imagen como una cadena Base64 (Data URL).
 * ESTA ES LA FUNCIÓN CLAVE PARA EVITAR EL BLOQUEO DE ESCRITURA.
 */
async function captureBase64(driver) {
    if (!driver) return null; 

    try {
        const screenshot = await driver.takeScreenshot();
        // Devolvemos el Base64 en formato Data URL para que Mochawesome lo entienda
        return `data:image/png;base64,${screenshot}`;
    } catch (e) {
        console.error("No se pudo tomar la captura (Problema del WebDriver).", e.message);
        return null;
    }
}

/**
 * Función que realiza el inicio de sesión.
 */
async function performLogin(driver) {
    console.log("Intentando iniciar sesión con método robusto...");
    
    // 1. Esperar a que el primer input aparezca
    await driver.wait(
        until.elementLocated(By.tagName('input')),
        DRIVER_TIMEOUT, 
        'Login Error: No se encontró ningún campo de entrada (<input>) en la página de Login.'
    );

    // 2. Obtener TODOS los campos de entrada
    let inputs = await driver.findElements(By.tagName('input')); 

    if (inputs.length < 2) {
        throw new Error('Login Error: Se necesitan al menos 2 campos de entrada (usuario y contraseña) pero solo se encontraron ' + inputs.length);
    }

    // 3. Asumimos el primer input es el usuario (user/admin)
    await inputs[0].sendKeys('admin@itla.edu.do'); 

    // 4. Asumimos el segundo input es la contraseña (password)
    await inputs[1].sendKeys('password123'); 
    
    // 5. Clic en el botón "Entrar"
    let loginButton = await driver.wait(
        until.elementLocated(By.xpath("//button[text()='Entrar']")),
        DRIVER_TIMEOUT,
        'Login Error: No se encontró el botón con el texto exacto "Entrar".'
    );
    await loginButton.click();
    
    console.log("Login enviado. Esperando pantalla de inventario...");
    
    // 6. Esperar a que el título "Inventario" aparezca 
    await driver.wait(
        until.elementLocated(By.xpath("//h1[contains(text(), 'Inventario')]")), 
        TIMEOUT, 
        'FINAL TIMEOUT: El Login falló o la pantalla de Inventario no cargó después de iniciar sesión. (Verifica credenciales)'
    );
}

describe('Pruebas de Automatización de Inventario (CRUD)', function() {
    this.timeout(TIMEOUT + 10000); 
    let driver;
    let newProductName = 'Producto Selenium ' + Date.now();
    let newProductId; 

    before(async function() {
        // --- CONFIGURACIÓN DE INICIO ROBUSTA (Headless) ---
        let options = new chrome.Options();
        options.addArguments('--headless=new'); 
        options.addArguments('--no-sandbox'); 
        options.addArguments('--disable-dev-shm-usage');

        driver = await new Builder()
            .forBrowser('chrome')
            .setChromeOptions(options)
            .build();
        
        await driver.get(targetUrl);
        
        // Ejecutamos la función de login
        await performLogin(driver);

        console.log(`Navegado a ${targetUrl}, login exitoso y aplicación lista.`);
    });

    after(async function() {
        // Añadimos un pequeño retraso para asegurar que los afterEach terminen.
        await new Promise(resolve => setTimeout(resolve, 500)); 
        if (driver) {
            await driver.quit();
        }
    });

    // Hook para tomar captura SOLO si la prueba falla
    afterEach(async function() {
        if (this.currentTest.state === 'failed') {
            const base64Data = await captureBase64(driver);
            if (base64Data) {
                // Configura el contexto de Mochawesome para incrustar la imagen
                this.currentTest.context = {
                    title: `Evidencia de Falla: ${this.currentTest.title}`,
                    value: base64Data
                };
                console.log(`[EVIDENCIA EMBEBIDA] Captura de falla incrustada en el reporte HTML.`);
            }
        }
    });

    // --- CASO DE PRUEBA 1: REGISTRO DE UN NUEVO PRODUCTO (HU-003) ---
    it('1. Debe registrar un nuevo producto correctamente', async function() {
        let addButton = await driver.wait(
            until.elementLocated(By.xpath("//button[text()='+ Agregar Producto']")), 
            DRIVER_TIMEOUT, 
            'El botón Agregar Producto no se encontró después del login.'
        );
        await addButton.click();

        await driver.findElement(By.id('nombre_producto')).sendKeys(newProductName);
        await driver.findElement(By.id('categoria')).sendKeys('Herramientas QA');
        await driver.findElement(By.id('precio')).sendKeys('25.50');
        await driver.findElement(By.id('stock')).sendKeys('10');

        let submitButton = await driver.findElement(By.xpath("//button[text()='Registrar']"));
        await submitButton.click();
        
        let newProductRow = await driver.wait(
            until.elementLocated(By.xpath(`//td[contains(text(), '${newProductName}')]/..`)), 
            TIMEOUT, 
            'El producto recién agregado no apareció en la lista.'
        );

        let idElement = await newProductRow.findElement(By.xpath(".//td[1]"));
        let fullIdText = await idElement.getText();
        newProductId = fullIdText.substring(0, fullIdText.indexOf('...'));

        let stockElement = await newProductRow.findElement(By.xpath(".//td[5]")); 
        let stockValue = await stockElement.getText();
        assert.equal(stockValue, '10', 'El stock del producto registrado no es el esperado.');
        console.log(`Producto ${newProductName} (ID: ${newProductId}...) registrado con éxito.`);
    });

    // --- CASO DE PRUEBA 2: CRITERIO DE RECHAZO (TC-ADD-002 / TC-UPD-002) ---
    it('2. Debe mostrar error al intentar registrar stock negativo (Criterio de Rechazo)', async function() {
        let addButton = await driver.findElement(By.xpath("//button[text()='+ Agregar Producto']"));
        await addButton.click();
        
        await driver.findElement(By.id('nombre_producto')).sendKeys('Producto Fallido');
        await driver.findElement(By.id('categoria')).sendKeys('Prueba');
        await driver.findElement(By.id('precio')).sendKeys('1');
        
        let stockInput = await driver.findElement(By.id('stock'));
        await stockInput.clear();
        await stockInput.sendKeys('-5'); // <-- Valor No Válido

        let submitButton = await driver.findElement(By.xpath("//button[text()='Registrar']"));
        await submitButton.click();

        let errorMessage = await driver.wait(
            until.elementLocated(By.className('form-error-message')), 
            DRIVER_TIMEOUT, 
            'El mensaje de error de validación no apareció.'
        );
        let errorText = await errorMessage.getText();
        
        assert.include(errorText, 'El Stock debe ser un número positivo.', 'El mensaje de error de stock negativo no es correcto.');

        let cancelButton = await driver.findElement(By.xpath("//button[text()='Cancelar']"));
        await cancelButton.click();
        console.log('Validación de stock negativo probada con éxito.');
    });

    // --- CASO DE PRUEBA 3: ACTUALIZAR PRODUCTO (HU-004) ---
    it('3. Debe actualizar el precio y stock de un producto existente y FALLAR (para generar captura)', async function() {
        let productRow = await driver.findElement(By.xpath(`//td[contains(text(), '${newProductName}')]/..`));
        
        let editButton = await productRow.findElement(By.xpath(".//button[text()='Editar']"));
        await editButton.click();

        let saveButton = await driver.wait(
            until.elementLocated(By.xpath("//button[text()='Guardar Cambios']")), 
            DRIVER_TIMEOUT, 
            'El formulario de edición no apareció.'
        );
        
        let stockInput = await driver.findElement(By.id('stock'));
        await stockInput.clear(); 
        await stockInput.sendKeys('20'); // Nuevo stock
        
        let priceInput = await driver.findElement(By.id('precio'));
        await priceInput.clear(); 
        await priceInput.sendKeys('50.00'); // Nuevo precio

        await saveButton.click();

        await driver.wait(
            until.stalenessOf(saveButton), 
            DRIVER_TIMEOUT, 
            'El formulario de edición no se cerró después de guardar.'
        );

        let updatedRow = await driver.findElement(By.xpath(`//td[contains(text(), '${newProductName}')]/..`));
        let updatedStockElement = await updatedRow.findElement(By.xpath(".//td[5]")); 
        let updatedStockValue = await updatedStockElement.getText();
        
        // ¡FALLO FORZADO AQUI! (Esto activa la captura y la incrustación)
        assert.equal(updatedStockValue, '99', 'FORZANDO FALLO: El stock del producto no es 99.');
    });

    // --- CASO DE PRUEBA 4: FILTRADO DE PRODUCTOS (HU-002) ---
    it('4. Debe buscar el producto por nombre y filtrar la tabla', async function() {
        // Asume que el campo de búsqueda es un input simple en la página principal
        let searchInput = await driver.wait(
            until.elementLocated(By.xpath("//input[@placeholder='Buscar por nombre...'] | //input[@type='text' and not(@id)]")), 
            DRIVER_TIMEOUT, 
            'El campo de búsqueda o filtro no se encontró.'
        );
        
        // Escribe el nombre del producto creado en el Caso 1
        await searchInput.sendKeys(newProductName);
        
        // Espera a que la tabla se actualice y solo quede 1 fila de datos
        // Usamos tbody/tr para contar las filas de datos (excluyendo el encabezado)
        let productRows = await driver.wait(
            until.elementsLocated(By.xpath("//tbody/tr")), 
            DRIVER_TIMEOUT, 
            'No se encontró ninguna fila después de aplicar el filtro.'
        );
        
        // Verifica que solo aparezca 1 fila (la del producto recién creado)
        assert.equal(productRows.length, 1, 'El filtro no funcionó correctamente: se esperaban 1 fila, pero se encontraron ' + productRows.length);
        
        console.log(`Filtro exitoso: solo se mostró el producto: ${newProductName}`);

        // Limpia el campo de búsqueda para restablecer la tabla para la siguiente prueba
        await searchInput.clear();
        
        // Espera a que la tabla se restablezca con múltiples productos
        await driver.wait(
            until.elementsLocated(By.xpath("//tbody/tr[2]")), 
            DRIVER_TIMEOUT, 
            'La tabla no se restableció después de borrar el filtro.'
        );
    });
});