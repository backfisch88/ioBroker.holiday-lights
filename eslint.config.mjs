import config from '@iobroker/eslint-config';

export default [
    ...config,
    {
        ignores: ['admin/**', '.dev-server/**'],
    },
    {
        files: ['test/**/*.js'],
        languageOptions: {
            globals: { describe: 'readonly', it: 'readonly' },
        },
    },
];
