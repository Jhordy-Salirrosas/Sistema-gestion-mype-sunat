import type { Config } from 'jest';

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',

  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },

  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        tsconfig: {
          module: 'commonjs',
          moduleResolution: 'node16',
          resolvePackageJsonExports: false,
          target: 'ES2021',
          isolatedModules: true,
          esModuleInterop: true,
        },
      },
    ],
  },

  // With --experimental-vm-modules, Jest 30 handles ESM packages natively
  // via vm.SourceTextModule (supportsSyncEvaluate). No need to transform
  // node_modules — only our .ts source files get compiled to CJS by ts-jest.
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/generated/**',
  ],
  coverageDirectory: './coverage',
  coverageThreshold: {
    global: {
      statements: 80,
      branches: 80,
      functions: 80,
      lines: 80,
    },
  },
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/test/setup.ts'],

  /**
   * Presupuesto por prueba.
   *
   * Las suites de facturación ejecutan el validador SFS real: cada caso lanza
   * Python, importa lxml y carga los esquemas XSD/XSL. Ese arranque en frío
   * supera los 5 s por defecto en Windows —sobre todo en la primera corrida,
   * con el antivirus revisando el intérprete— y la prueba fallaba por tiempo,
   * no por el XML. En Linux tarda milisegundos, así que ampliar el presupuesto
   * no relaja ninguna comprobación: solo evita el falso negativo del entorno.
   */
  testTimeout: 30_000,
};

export default config;