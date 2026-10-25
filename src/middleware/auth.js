const jwt = require('jsonwebtoken');

const unauthorizedResponse = {
  success: false,
  message: 'Authentication required'
};

function authenticate(request, response, next) {
  const authorizationHeader = request.get('Authorization');
  const [scheme, token] = authorizationHeader
    ? authorizationHeader.split(' ')
    : [];

  if (
    !scheme ||
    scheme.toLowerCase() !== 'bearer' ||
    !token ||
    authorizationHeader.split(' ').length !== 2
  ) {
    return response.status(401).json(unauthorizedResponse);
  }

  try {
    request.user = jwt.verify(token, process.env.JWT_SECRET);
    return next();
  } catch {
    return response.status(401).json(unauthorizedResponse);
  }
}

module.exports = authenticate;
